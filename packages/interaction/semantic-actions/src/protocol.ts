/** Transport-neutral version negotiation for semantic sessions. */
export const semanticLimits = Object.freeze({ frame: 65536, backlog: 1048576, inFlight: 32, observations: 64 })
const supported = ['snapshot.v1', 'catalog.v1', 'attempt.v1', 'plan.v1'] as const

/** The intersection describes wire support only. The authorized catalog controls availability. */
export interface NegotiatedSession {
  protocol: 1
  features: string[]
  limits: typeof semanticLimits
}

/** Validate the first frame before constructing a Peer. Omitted lists select legacy v1.
 * @param hello - parsed first message.
 * @param authenticated - whether the local transport requires a credential field.
 * @returns the common protocol and features, or undefined for an unsupported offer.
 */
export function negotiateSemantic(hello: Record<string, unknown>, authenticated: boolean): NegotiatedSession | undefined {
  const { versions = [1], features = [] } = hello
  if (hello.op !== 'hello' || authenticated !== Object.hasOwn(hello, 'token') ||
    Object.keys(hello).some(k => !['op', 'token', 'versions', 'features'].includes(k)) ||
    !Array.isArray(versions) || versions.length > 8 || !versions.includes(1) ||
    !versions.every(v => Number.isSafeInteger(v) && v > 0) ||
    !Array.isArray(features) || features.length > 32 ||
    !features.every(v => typeof v === 'string' && /^[a-z][a-z0-9.-]{0,63}$/.test(v))) return
  return { protocol: 1, features: supported.filter(v => features.includes(v)), limits: semanticLimits }
}
