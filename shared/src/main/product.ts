import type { Product, Prompts } from '../common/product'
import type { Guard } from './anonymizer'

// The app's profile in the main process. The app's entry (apps/<name>/src/main.ts) sets it
// in its first import, before any module here is evaluated, so it can be read anywhere,
// at module level too.

export const product = {} as Product & { prompts: Prompts; guard?: Guard }

/** `guard`, when the app has one, stands on the way of every request to the model (anonymizer). */
export function setProduct(profile: Product, prompts: Prompts, guard?: Guard) {
  Object.assign(product, profile, { prompts, guard })
}
