// What dictation needs from Windows that Electron has no API for: the hold key, pasting,
// the clipboard as it was, the app in front, and whether the caret sits in a password
// field. The Windows twin of SpeltCore's HoldKeyMonitor, TextInserter and FrontApp
// (native/spelt/Sources/SpeltCore); Oats loads it in its main process (main/winput.ts).
//
//   startKeys(key, onKey)  key: "ralt" | "rctrl". onKey(event, ms): "press" | "release" |
//                          "other" (another key while held) | "escape" (swallowed, see below)
//   setHoldKey(key), stopKeys()
//   captureEscape(on)      while on, Esc goes to onKey("escape") and not to the app
//   isKeyDown()            the hold key's real state, to recover a lost release
//   paste()                Ctrl+V into the app in front
//   clipboardSequence()    changes whenever anyone writes the clipboard
//   saveClipboard()        [{format, data}], what is on the clipboard now
//   restoreClipboard(items)
//   setClipboardText(text) marked so clipboard history and cloud sync skip it
//   foreground()           {pid, exe, path, name, title} of the window in front, or null
//   focusInfo()            Promise<{secure, before}>: the focused field is a password field;
//                          the character before the caret, when the app tells (UI Automation)
//
// N-API only, so one build serves every Electron version.

#ifndef UNICODE
#define UNICODE
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
// CUIAutomation8 / IUIAutomation2 (timeouts) are Windows 8 and later; Oats needs 10 anyway.
#if !defined(_WIN32_WINNT) || _WIN32_WINNT < 0x0A00
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>
#include <ole2.h>
#include <UIAutomation.h>
#include <node_api.h>

#include <atomic>
#include <cstring>
#include <cwchar>
#include <cwctype>
#include <string>
#include <vector>

#pragma comment(lib, "user32.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "oleaut32.lib")
#pragma comment(lib, "version.lib")

// ---- helpers ----

static std::string Utf8(const wchar_t *s, int len = -1) {
  if (!s) return std::string();
  int n = WideCharToMultiByte(CP_UTF8, 0, s, len, nullptr, 0, nullptr, nullptr);
  if (n <= 0) return std::string();
  std::string out(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, s, len, &out[0], n, nullptr, nullptr);
  if (len == -1 && !out.empty() && out.back() == '\0') out.pop_back();
  return out;
}

static std::wstring Wide(const std::string &s) {
  if (s.empty()) return std::wstring();
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
  std::wstring out(n, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), &out[0], n);
  return out;
}

static std::string StringArg(napi_env env, napi_value value) {
  size_t len = 0;
  if (napi_get_value_string_utf8(env, value, nullptr, 0, &len) != napi_ok) return std::string();
  std::string out(len, '\0');
  napi_get_value_string_utf8(env, value, &out[0], len + 1, &len);
  return out;
}

static napi_value Bool(napi_env env, bool b) {
  napi_value out;
  napi_get_boolean(env, b, &out);
  return out;
}

static napi_value Undefined(napi_env env) {
  napi_value out;
  napi_get_undefined(env, &out);
  return out;
}

static napi_value Str(napi_env env, const std::string &s) {
  napi_value out;
  napi_create_string_utf8(env, s.data(), s.size(), &out);
  return out;
}

static void Set(napi_env env, napi_value obj, const char *key, napi_value value) {
  napi_set_named_property(env, obj, key, value);
}

static int VkOf(const std::string &key) { return key == "rctrl" ? VK_RCONTROL : VK_RMENU; }

// ---- the hold key ----

// The hook runs on its own thread with its own message loop, so a busy JavaScript thread
// can never make Windows drop it for being slow (LowLevelHooksTimeout). It only decides
// what to swallow and posts events on; everything else happens in JavaScript.

enum KeyEventType { kPress, kRelease, kOther, kEscape };

struct KeyEvent {
  KeyEventType type;
  double time;
};

// An unassigned virtual key, sent between Alt's press and release so Windows doesn't take
// a lone Alt for "open the menu bar" (AutoHotkey's menu mask does the same).
static const WORD kMaskKey = 0xE8;
static const UINT kMaskMessage = WM_APP + 1;

static napi_threadsafe_function g_onKey = nullptr;
static HANDLE g_thread = nullptr;
static std::atomic<DWORD> g_threadId{0};
/** Set by the key thread once it tried to install the hook: 1 installed, -1 refused. */
static std::atomic<int> g_hookState{0};
static HANDLE g_hookTried = nullptr;
static std::atomic<int> g_holdVk{VK_RMENU};
static std::atomic<bool> g_captureEscape{false};
// Hook thread only.
static bool g_held = false;
static bool g_swallowEscapeUp = false;

static void Post(KeyEventType type, DWORD time) {
  if (!g_onKey) return;
  KeyEvent *e = new KeyEvent{type, (double)time};
  if (napi_call_threadsafe_function(g_onKey, e, napi_tsfn_nonblocking) != napi_ok) delete e;
}

static LRESULT CALLBACK KeyHook(int code, WPARAM wParam, LPARAM lParam) {
  if (code == HC_ACTION) {
    const KBDLLHOOKSTRUCT *k = (const KBDLLHOOKSTRUCT *)lParam;
    // Our own Ctrl+V and menu mask, and other programs' synthetic keys, are not the user's.
    if (!(k->flags & LLKHF_INJECTED)) {
      const bool down = wParam == WM_KEYDOWN || wParam == WM_SYSKEYDOWN;
      const DWORD vk = k->vkCode;
      const int hold = g_holdVk.load();
      if ((int)vk == hold) {
        // The key itself always reaches the app: holding it with another key is a shortcut.
        if (down && !g_held) {
          g_held = true;
          Post(kPress, k->time);
          if (hold == VK_RMENU) PostThreadMessageW(GetCurrentThreadId(), kMaskMessage, 0, 0);
        } else if (!down && g_held) {
          g_held = false;
          Post(kRelease, k->time);
        }
      } else if (vk == VK_LCONTROL && (k->scanCode & 0x200)) {
        // The left Ctrl that AltGr layouts send along with right Alt: part of the hold key.
      } else if (vk == VK_ESCAPE) {
        if (down && g_captureEscape.load()) {
          g_swallowEscapeUp = true;
          Post(kEscape, k->time);
          return 1;
        }
        if (!down && g_swallowEscapeUp) {
          g_swallowEscapeUp = false;
          return 1;
        }
        if (down && g_held) Post(kOther, k->time);
      } else if (down && g_held) {
        Post(kOther, k->time);
      }
    }
  }
  return CallNextHookEx(nullptr, code, wParam, lParam);
}

static void SendMaskKey() {
  INPUT in[2] = {};
  in[0].type = INPUT_KEYBOARD;
  in[0].ki.wVk = kMaskKey;
  in[1].type = INPUT_KEYBOARD;
  in[1].ki.wVk = kMaskKey;
  in[1].ki.dwFlags = KEYEVENTF_KEYUP;
  SendInput(2, in, sizeof(INPUT));
}

static DWORD WINAPI KeyThread(LPVOID) {
  MSG msg;
  // Makes the thread's message queue before anyone posts to it.
  PeekMessageW(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
  g_held = false;
  g_swallowEscapeUp = false;
  HHOOK hook = SetWindowsHookExW(WH_KEYBOARD_LL, KeyHook, GetModuleHandleW(nullptr), 0);
  g_threadId = GetCurrentThreadId();
  g_hookState = hook ? 1 : -1;
  SetEvent(g_hookTried);
  if (!hook) return 1;
  while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
    // Sent after the hook returns, so it lands after the Alt press it masks.
    if (msg.message == kMaskMessage) SendMaskKey();
  }
  UnhookWindowsHookEx(hook);
  return 0;
}

static const char *KeyEventName(KeyEventType t) {
  switch (t) {
    case kPress: return "press";
    case kRelease: return "release";
    case kOther: return "other";
    case kEscape: return "escape";
  }
  return "other";
}

static void CallOnKey(napi_env env, napi_value js_cb, void *, void *data) {
  KeyEvent *e = (KeyEvent *)data;
  if (env && js_cb) {
    napi_value args[2], undefined;
    args[0] = Str(env, KeyEventName(e->type));
    napi_create_double(env, e->time, &args[1]);
    napi_get_undefined(env, &undefined);
    napi_call_function(env, undefined, js_cb, 2, args, nullptr);
  }
  delete e;
}

static void StopKeyThread() {
  if (g_thread) {
    DWORD id = g_threadId.load();
    if (id) PostThreadMessageW(id, WM_QUIT, 0, 0);
    WaitForSingleObject(g_thread, 2000);
    CloseHandle(g_thread);
    g_thread = nullptr;
    g_threadId = 0;
  }
  if (g_onKey) {
    napi_release_threadsafe_function(g_onKey, napi_tsfn_release);
    g_onKey = nullptr;
  }
  g_captureEscape = false;
}

static napi_value StartKeys(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) {
    napi_throw_type_error(env, nullptr, "startKeys(key, onKey)");
    return nullptr;
  }
  StopKeyThread();
  g_holdVk = VkOf(StringArg(env, argv[0]));
  napi_value name;
  napi_create_string_utf8(env, "winput.keys", NAPI_AUTO_LENGTH, &name);
  if (napi_create_threadsafe_function(env, argv[1], nullptr, name, 0, 1, nullptr, nullptr, nullptr, CallOnKey,
                                      &g_onKey) != napi_ok) {
    napi_throw_error(env, nullptr, "could not create the key callback");
    return nullptr;
  }
  // Doesn't keep the process alive by itself.
  napi_unref_threadsafe_function(env, g_onKey);

  if (!g_hookTried) g_hookTried = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  ResetEvent(g_hookTried);
  g_hookState = 0;
  g_thread = CreateThread(nullptr, 0, KeyThread, nullptr, 0, nullptr);
  if (g_thread) WaitForSingleObject(g_hookTried, 2000);
  const bool ok = g_hookState.load() == 1;
  if (!ok) StopKeyThread();
  return Bool(env, ok);
}

static napi_value StopKeys(napi_env env, napi_callback_info) {
  StopKeyThread();
  return Undefined(env);
}

static napi_value SetHoldKey(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc >= 1) g_holdVk = VkOf(StringArg(env, argv[0]));
  return Undefined(env);
}

static napi_value CaptureEscape(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  bool on = false;
  if (argc >= 1) napi_get_value_bool(env, argv[0], &on);
  g_captureEscape = on;
  return Undefined(env);
}

static napi_value IsKeyDown(napi_env env, napi_callback_info) {
  return Bool(env, (GetAsyncKeyState(g_holdVk.load()) & 0x8000) != 0);
}

// ---- typing ----

static napi_value Paste(napi_env env, napi_callback_info) {
  INPUT in[4] = {};
  for (auto &i : in) i.type = INPUT_KEYBOARD;
  in[0].ki.wVk = VK_CONTROL;
  in[1].ki.wVk = 'V';
  in[2].ki.wVk = 'V';
  in[2].ki.dwFlags = KEYEVENTF_KEYUP;
  in[3].ki.wVk = VK_CONTROL;
  in[3].ki.dwFlags = KEYEVENTF_KEYUP;
  // Fewer than 4 sent: another program blocks input, or the window in front runs as
  // administrator (Windows doesn't let a normal program type into it).
  return Bool(env, SendInput(4, in, sizeof(INPUT)) == 4);
}

// ---- the clipboard ----

// A message-only window owns what we put on the clipboard: with no owner, Windows
// refuses SetClipboardData after EmptyClipboard.
static HWND ClipboardOwner() {
  static HWND hwnd = nullptr;
  if (!hwnd) hwnd = CreateWindowExW(0, L"STATIC", L"oats-winput", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, nullptr, nullptr);
  return hwnd;
}

static bool OpenClipboardRetrying() {
  // Another program may hold it for a moment (clipboard managers do).
  for (int i = 0; i < 10; i++) {
    if (OpenClipboard(ClipboardOwner())) return true;
    Sleep(10);
  }
  return false;
}

static bool PutBytes(UINT format, const void *data, size_t size) {
  HGLOBAL h = GlobalAlloc(GMEM_MOVEABLE, size ? size : 1);
  if (!h) return false;
  void *p = GlobalLock(h);
  if (!p) {
    GlobalFree(h);
    return false;
  }
  if (size) memcpy(p, data, size);
  GlobalUnlock(h);
  if (!SetClipboardData(format, h)) {
    GlobalFree(h);
    return false;
  }
  return true;
}

static napi_value ClipboardSequence(napi_env env, napi_callback_info) {
  napi_value out;
  napi_create_uint32(env, GetClipboardSequenceNumber(), &out);
  return out;
}

static bool IsMemoryFormat(UINT f) {
  // Handles that aren't global memory can't be copied byte for byte; Windows makes
  // these from CF_DIB / CF_UNICODETEXT again anyway.
  switch (f) {
    case CF_BITMAP: case CF_METAFILEPICT: case CF_PALETTE: case CF_ENHMETAFILE: case CF_OWNERDISPLAY:
    case CF_DSPBITMAP: case CF_DSPMETAFILEPICT: case CF_DSPENHMETAFILE: case CF_TEXT: case CF_OEMTEXT:
    case CF_DIBV5:
      return false;
  }
  return !(f >= CF_GDIOBJFIRST && f <= CF_GDIOBJLAST);
}

static napi_value SaveClipboard(napi_env env, napi_callback_info) {
  napi_value list;
  napi_create_array(env, &list);
  if (!OpenClipboardRetrying()) return list;
  uint32_t n = 0;
  size_t total = 0;
  for (UINT f = EnumClipboardFormats(0); f; f = EnumClipboardFormats(f)) {
    if (!IsMemoryFormat(f)) continue;
    HANDLE h = GetClipboardData(f);
    if (!h) continue;
    SIZE_T size = GlobalSize(h);
    // A huge copy (a spreadsheet's every format) isn't worth holding: it's left out.
    if (total + size > 64u * 1024 * 1024) continue;
    void *p = GlobalLock(h);
    if (!p) continue;
    napi_value item, data, format;
    void *copy = nullptr;
    napi_create_buffer_copy(env, size, p, &copy, &data);
    GlobalUnlock(h);
    total += size;
    napi_create_object(env, &item);
    napi_create_uint32(env, f, &format);
    Set(env, item, "format", format);
    Set(env, item, "data", data);
    napi_set_element(env, list, n++, item);
  }
  CloseClipboard();
  return list;
}

static napi_value RestoreClipboard(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1 || !OpenClipboardRetrying()) return Bool(env, false);
  EmptyClipboard();
  uint32_t length = 0;
  napi_get_array_length(env, argv[0], &length);
  for (uint32_t i = 0; i < length; i++) {
    napi_value item, format, data;
    napi_get_element(env, argv[0], i, &item);
    napi_get_named_property(env, item, "format", &format);
    napi_get_named_property(env, item, "data", &data);
    uint32_t f = 0;
    void *bytes = nullptr;
    size_t size = 0;
    if (napi_get_value_uint32(env, format, &f) != napi_ok) continue;
    if (napi_get_buffer_info(env, data, &bytes, &size) != napi_ok) continue;
    PutBytes(f, bytes, size);
  }
  CloseClipboard();
  return Bool(env, true);
}

static napi_value SetClipboardText(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1) return Bool(env, false);
  std::wstring text = Wide(StringArg(env, argv[0]));
  if (!OpenClipboardRetrying()) return Bool(env, false);
  EmptyClipboard();
  bool ok = PutBytes(CF_UNICODETEXT, text.c_str(), (text.size() + 1) * sizeof(wchar_t));
  // Keep the dictation out of Win+V history, cloud sync and clipboard managers.
  const DWORD zero = 0;
  PutBytes(RegisterClipboardFormatW(L"ExcludeClipboardContentFromMonitorProcessing"), &zero, sizeof(zero));
  PutBytes(RegisterClipboardFormatW(L"CanIncludeInClipboardHistory"), &zero, sizeof(zero));
  PutBytes(RegisterClipboardFormatW(L"CanUploadToCloudClipboard"), &zero, sizeof(zero));
  CloseClipboard();
  return Bool(env, ok);
}

// ---- the app in front ----

static std::wstring ProcessPath(DWORD pid) {
  std::wstring path;
  HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!p) return path;
  wchar_t buf[MAX_PATH * 2];
  DWORD size = (DWORD)(sizeof(buf) / sizeof(buf[0]));
  if (QueryFullProcessImageNameW(p, 0, buf, &size)) path.assign(buf, size);
  CloseHandle(p);
  return path;
}

static std::wstring BaseName(const std::wstring &path) {
  size_t slash = path.find_last_of(L"\\/");
  return slash == std::wstring::npos ? path : path.substr(slash + 1);
}

/** The program's own name ("Google Chrome"), from its version resource. */
static std::wstring Description(const std::wstring &path) {
  DWORD ignored = 0;
  DWORD size = GetFileVersionInfoSizeW(path.c_str(), &ignored);
  if (!size) return std::wstring();
  std::vector<BYTE> data(size);
  if (!GetFileVersionInfoW(path.c_str(), 0, size, data.data())) return std::wstring();
  struct Translation {
    WORD language;
    WORD codePage;
  } *translations = nullptr;
  UINT bytes = 0;
  if (!VerQueryValueW(data.data(), L"\\VarFileInfo\\Translation", (LPVOID *)&translations, &bytes) || !bytes) {
    return std::wstring();
  }
  wchar_t key[64];
  wsprintfW(key, L"\\StringFileInfo\\%04x%04x\\FileDescription", translations[0].language, translations[0].codePage);
  wchar_t *value = nullptr;
  UINT length = 0;
  if (!VerQueryValueW(data.data(), key, (LPVOID *)&value, &length) || !length) return std::wstring();
  return std::wstring(value, wcsnlen(value, length));
}

struct ChildSearch {
  DWORD framePid;
  DWORD pid;
};

static BOOL CALLBACK FindAppChild(HWND child, LPARAM param) {
  ChildSearch *s = (ChildSearch *)param;
  DWORD pid = 0;
  GetWindowThreadProcessId(child, &pid);
  if (pid && pid != s->framePid) {
    s->pid = pid;
    return FALSE;
  }
  return TRUE;
}

static napi_value Foreground(napi_env env, napi_callback_info) {
  HWND w = GetForegroundWindow();
  napi_value out;
  if (!w) {
    napi_get_null(env, &out);
    return out;
  }
  DWORD pid = 0;
  GetWindowThreadProcessId(w, &pid);
  std::wstring path = ProcessPath(pid);
  // Store apps draw inside ApplicationFrameHost's frame; the app is the child's process.
  if (_wcsicmp(BaseName(path).c_str(), L"ApplicationFrameHost.exe") == 0) {
    ChildSearch s{pid, 0};
    EnumChildWindows(w, FindAppChild, (LPARAM)&s);
    if (s.pid) {
      pid = s.pid;
      path = ProcessPath(pid);
    }
  }
  wchar_t title[512];
  int titleLength = GetWindowTextW(w, title, (int)(sizeof(title) / sizeof(title[0])));
  std::wstring exe = BaseName(path);
  std::wstring name = path.empty() ? std::wstring() : Description(path);
  if (name.empty()) name = exe.size() > 4 ? exe.substr(0, exe.size() - 4) : exe;

  napi_create_object(env, &out);
  napi_value pidValue;
  napi_create_uint32(env, pid, &pidValue);
  Set(env, out, "pid", pidValue);
  Set(env, out, "exe", Str(env, Utf8(exe.c_str())));
  Set(env, out, "path", Str(env, Utf8(path.c_str())));
  Set(env, out, "name", Str(env, Utf8(name.c_str())));
  Set(env, out, "title", Str(env, Utf8(title, titleLength)));
  return out;
}

// ---- the focused field (UI Automation, off the main thread) ----

struct FocusWork {
  napi_async_work work = nullptr;
  napi_deferred deferred = nullptr;
  bool secure = false;
  bool hasBefore = false;
  std::wstring before;
};

template <class T>
static void Release(T *&p) {
  if (p) p->Release();
  p = nullptr;
}

/** A classic Win32 edit box with ES_PASSWORD, which UI Automation reports too, but cheaper. */
static bool Win32PasswordEdit() {
  HWND fg = GetForegroundWindow();
  if (!fg) return false;
  GUITHREADINFO gti = {sizeof(gti)};
  if (!GetGUIThreadInfo(GetWindowThreadProcessId(fg, nullptr), &gti) || !gti.hwndFocus) return false;
  wchar_t cls[64];
  if (!GetClassNameW(gti.hwndFocus, cls, 64)) return false;
  for (wchar_t *c = cls; *c; c++) *c = (wchar_t)towlower(*c);
  return wcsstr(cls, L"edit") && (GetWindowLongPtrW(gti.hwndFocus, GWL_STYLE) & ES_PASSWORD);
}

static void FocusExecute(napi_env, void *data) {
  FocusWork *w = (FocusWork *)data;
  w->secure = Win32PasswordEdit();
  if (w->secure) return;
  HRESULT init = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
  IUIAutomation *uia = nullptr;
  IUIAutomationElement *el = nullptr;
  IUIAutomationTextPattern *text = nullptr;
  IUIAutomationTextRangeArray *selection = nullptr;
  IUIAutomationTextRange *range = nullptr;
  IUIAutomationTextRange *previous = nullptr;
  do {
    // CUIAutomation8 has timeouts, so an app that hangs can't hang dictation with it.
    if (FAILED(CoCreateInstance(__uuidof(CUIAutomation8), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&uia))) &&
        FAILED(CoCreateInstance(__uuidof(CUIAutomation), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&uia)))) {
      break;
    }
    IUIAutomation2 *uia2 = nullptr;
    if (SUCCEEDED(uia->QueryInterface(IID_PPV_ARGS(&uia2)))) {
      uia2->put_ConnectionTimeout(300);
      uia2->put_TransactionTimeout(300);
      uia2->Release();
    }
    if (FAILED(uia->GetFocusedElement(&el)) || !el) break;
    BOOL password = FALSE;
    if (SUCCEEDED(el->get_CurrentIsPassword(&password)) && password) {
      w->secure = true;
      break;
    }
    if (FAILED(el->GetCurrentPatternAs(UIA_TextPatternId, IID_PPV_ARGS(&text))) || !text) break;
    if (FAILED(text->GetSelection(&selection)) || !selection) break;
    int count = 0;
    if (FAILED(selection->get_Length(&count)) || count < 1) break;
    if (FAILED(selection->GetElement(0, &range)) || !range) break;
    if (FAILED(range->Clone(&previous)) || !previous) break;
    // Collapse to the start of the selection, then reach one character back.
    previous->MoveEndpointByRange(TextPatternRangeEndpoint_End, previous, TextPatternRangeEndpoint_Start);
    int moved = 0;
    if (FAILED(previous->MoveEndpointByUnit(TextPatternRangeEndpoint_Start, TextUnit_Character, -1, &moved))) break;
    w->hasBefore = true;  // at the very start of the field: nothing before
    if (moved == 0) break;
    BSTR s = nullptr;
    if (SUCCEEDED(previous->GetText(4, &s)) && s) {
      UINT n = SysStringLen(s);
      if (n) {
        // The last character, or the last two when they are a surrogate pair.
        UINT from = n >= 2 && IS_SURROGATE_PAIR(s[n - 2], s[n - 1]) ? n - 2 : n - 1;
        w->before.assign(s + from, n - from);
      }
      SysFreeString(s);
    }
  } while (false);
  Release(previous);
  Release(range);
  Release(selection);
  Release(text);
  Release(el);
  Release(uia);
  if (SUCCEEDED(init)) CoUninitialize();
}

static void FocusComplete(napi_env env, napi_status, void *data) {
  FocusWork *w = (FocusWork *)data;
  napi_value out, before;
  napi_create_object(env, &out);
  Set(env, out, "secure", Bool(env, w->secure));
  if (w->hasBefore) {
    before = Str(env, Utf8(w->before.c_str(), (int)w->before.size()));
  } else {
    napi_get_null(env, &before);
  }
  Set(env, out, "before", before);
  napi_resolve_deferred(env, w->deferred, out);
  napi_delete_async_work(env, w->work);
  delete w;
}

static napi_value FocusInfo(napi_env env, napi_callback_info) {
  FocusWork *w = new FocusWork();
  napi_value promise, name;
  napi_create_promise(env, &w->deferred, &promise);
  napi_create_string_utf8(env, "winput.focusInfo", NAPI_AUTO_LENGTH, &name);
  napi_create_async_work(env, nullptr, name, FocusExecute, FocusComplete, w, &w->work);
  napi_queue_async_work(env, w->work);
  return promise;
}

// ---- module ----

static void Cleanup(void *) { StopKeyThread(); }

// Like a JavaScript module's exports: napi_default makes them non-enumerable, so Object.keys()
// on the addon came back empty.
static const napi_property_attributes kExport =
    static_cast<napi_property_attributes>(napi_writable | napi_enumerable | napi_configurable);

static napi_value Init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
      {"startKeys", nullptr, StartKeys, nullptr, nullptr, nullptr, kExport, nullptr},
      {"stopKeys", nullptr, StopKeys, nullptr, nullptr, nullptr, kExport, nullptr},
      {"setHoldKey", nullptr, SetHoldKey, nullptr, nullptr, nullptr, kExport, nullptr},
      {"captureEscape", nullptr, CaptureEscape, nullptr, nullptr, nullptr, kExport, nullptr},
      {"isKeyDown", nullptr, IsKeyDown, nullptr, nullptr, nullptr, kExport, nullptr},
      {"paste", nullptr, Paste, nullptr, nullptr, nullptr, kExport, nullptr},
      {"clipboardSequence", nullptr, ClipboardSequence, nullptr, nullptr, nullptr, kExport, nullptr},
      {"saveClipboard", nullptr, SaveClipboard, nullptr, nullptr, nullptr, kExport, nullptr},
      {"restoreClipboard", nullptr, RestoreClipboard, nullptr, nullptr, nullptr, kExport, nullptr},
      {"setClipboardText", nullptr, SetClipboardText, nullptr, nullptr, nullptr, kExport, nullptr},
      {"foreground", nullptr, Foreground, nullptr, nullptr, nullptr, kExport, nullptr},
      {"focusInfo", nullptr, FocusInfo, nullptr, nullptr, nullptr, kExport, nullptr},
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  napi_add_env_cleanup_hook(env, Cleanup, nullptr);
  return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, Init)
