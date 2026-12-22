import semver from 'semver'
import { nativeApi, platforms, support, catalog, type Platform, type Component } from './sdk.ts'

export interface AdapterManifest {
  packageName: string
  range: string
  api: number
  service: string
  controls: readonly Component[]
  platforms?: readonly Platform[]
}
export type Availability = 'unknown' | 'missing' | 'version' | 'api' | 'unsupported' | 'ready'

/** Pure version/capability check. Does not authorize or load package code. */
export function matchAdapter(
  manifest: AdapterManifest | undefined,
  version: string | undefined,
  platform: Platform,
): Availability {
  if (!manifest) return 'missing'
  if (!version || !semver.valid(version)) return 'unknown'
  if (!semver.satisfies(version, manifest.range, { includePrerelease: true })) return 'version'
  if (manifest.api !== nativeApi) return 'api'
  if (manifest.platforms && !manifest.platforms.includes(platform)) return 'unsupported'
  if (
    manifest.controls.some(k => !Object.hasOwn(catalog, k) || support(k, platform) === 'unavailable')
  )
    return 'unsupported'
  return 'ready'
}
export function coverage(manifest: AdapterManifest | undefined, version?: string) {
  return platforms.map(platform => ({ platform, status: matchAdapter(manifest, version, platform) }))
}
