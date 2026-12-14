import { apply, name, inject } from '../lib/index.js'

const tools = {
  register(tool) { console.log('TOOL', tool.name, Object.keys(tool), tool.parameters?.type); return () => {} },
  guard(fn) { console.log('GUARD registered', typeof fn); return () => {} },
}
const webServer = {
  register(route) { console.log('ROUTE', route.kind, route.path); return () => {} },
}
const systemPrompt = {
  section(section) { console.log('SECTION', section.name, section.order); },
}
const services = { tools, webServer, systemPrompt }
const ctx = {
  get(name) { return services[name] },
  effect(fn) { const disposer = fn(); return typeof disposer === 'function' ? disposer : () => {} },
}
console.log('NAME', name, 'INJECT', inject)
apply(ctx, {})
console.log('SMOKE OK')