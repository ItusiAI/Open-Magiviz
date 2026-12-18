import { getProviderName } from './config'
import { httpProvider } from './http-provider'
import type { GenerationCapability, GenerationProvider } from './types'

/**
 * Provider 注册表。
 *
 * 新增服务商时：
 *   1. 在 lib/ai-providers/ 下实现 lib/ai-providers/types.ts 中的契约；
 *   2. 在这里注册名称；
 *   3. 部署时把对应的能力级环境变量设为该名称。
 *
 * kie-native 表示现有 Kie.ai 实现仍在原 route 内，避免迁移期间改变它的行为。
 */
const registry: Record<string, GenerationProvider> = {
  kie: { name: 'kie', mode: 'kie-native' },
  http: httpProvider,
}

export function getProvider(capability: GenerationCapability): GenerationProvider {
  const name = getProviderName(capability)
  const provider = registry[name]

  if (!provider) {
    throw new Error(
      `未知的 AI 生成服务商 "${name}"（能力：${capability}）。可选值：${Object.keys(registry).join(', ')}`,
    )
  }

  if (provider.mode === 'kie-native') return provider

  const hasHandler = capability === 'character'
    ? Boolean(provider.generateCharacter)
    : capability === 'storyboard'
      ? Boolean(provider.generateStoryboard)
      : Boolean(provider.generateVideo)

  if (!hasHandler) {
    throw new Error(`服务商 "${name}" 不支持 ${capability} 生成`)
  }

  return provider
}

export function isKieNative(capability: GenerationCapability): boolean {
  return getProvider(capability).mode === 'kie-native'
}

export { describeProviderConfig, getConfiguredProviderNames, getProviderName } from './config'
export type * from './types'
