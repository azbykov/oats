import type { Guard } from '../../../shared/src/main/anonymizer'
import { setProduct } from '../../../shared/src/main/product'
import { product } from './product'
import { prompts } from './prompts'

// Every request to a model passes through here first: names, contacts, workplaces and small
// places leave the computer as labels. There is no setting that turns it off. Loaded on the
// first request, because the shared code it needs reads the profile as it loads.
const load = async () => (await import('../../../shared/src/main/anonymizer/guard')).guard
const guard: Guard = {
  hide: async (prompt) => (await load()).hide(prompt),
  unsure: async (text) => (await load()).unsure(text),
  forms: async (words) => (await load()).forms(words)
}

// Imported first by main.ts: the shared code reads the profile as it loads.
setProduct(product, prompts, guard)
