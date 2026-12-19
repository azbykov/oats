{
  "targets": [
    {
      "target_name": "oats_winput",
      "sources": ["winput.cc"],
      "conditions": [
        ["OS=='win'", {
          "libraries": ["user32.lib", "ole32.lib", "oleaut32.lib", "version.lib"],
          "msvs_settings": { "VCCLCompilerTool": { "AdditionalOptions": ["/utf-8"] } }
        }]
      ]
    }
  ]
}
