"use client"

import { Download, Eye, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'

import { useWorkflow } from '../workflow-context'

/**
 * 步骤 2：主角展示。
 *
 * 展示角色列表（缩略图、名称、描述、定位），
 * 并提供查看 / 下载 / 编辑 / 重新生成入口。
 */
export function WorkflowStepCharacter() {
  const t = useTranslations('operate')
  const { state, actions } = useWorkflow()
  const {
    characterData,
    workflowLoading,
    workflowStep,
    workflowPaused,
    isRegeneratingCharacterId,
    downloadingKey,
  } = state

  if (!characterData || characterData.length === 0) return null

  return (
    <div className="p-4 rounded-lg bg-muted/50 border border-border space-y-4">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold">{t('characterListTitle', { count: characterData.length })}</span>
      </div>

      {/* 主角列表 */}
      <div className="space-y-3">
        {characterData.map((character: any, index: number) => (
          <div key={character.id || index} className="p-3 rounded-lg bg-background border border-border">
            <div className="flex gap-3">
              <div className="w-12 h-12 md:w-16 md:h-16 rounded-lg overflow-hidden relative bg-muted/20 flex items-center justify-center">
                {character.thumbnailUrl || character.imageUrl ? (
                  <img
                    src={character.thumbnailUrl || character.imageUrl}
                    alt={character.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" className="w-10 h-10 text-muted-foreground">
                    <rect x="4" y="4" width="92" height="92" rx="8" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.06" />
                    <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
                      <path d="M10 10 L90 90" opacity="0.12" />
                      <path d="M10 90 L90 10" opacity="0.08" />
                    </g>
                  </svg>
                )}

                {/* 失败状态显示（优先显示重新生成状态，然后才是错误） */}
                {isRegeneratingCharacterId === character.id ? (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg text-white text-xs">
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    {t('generating')}
                  </div>
                ) : character.generationError ? (
                  <div className="absolute inset-0 bg-red-500/80 flex items-center justify-center rounded-lg text-white text-xs p-1 text-center">
                    <span className="line-clamp-2">{character.generationError}</span>
                  </div>
                ) : (
                  /* 只要没有图片且没有错误就显示"正在生成" */
                  workflowLoading && workflowStep === 'character' && !(character.thumbnailUrl || character.imageUrl) ? (
                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-lg text-white text-xs">
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                      {t('generating')}
                    </div>
                  ) : null
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-bold mb-1">{t('characterNamePrefix', { name: character.name })}</h4>
                <p className="text-xs text-muted-foreground mb-2">{character.description}</p>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2 py-1 bg-blue-100 text-blue-800 rounded-full">{character.role}</span>
                </div>
              </div>
            </div>

            {/* 单个主角的操作按钮 */}
            <div className="flex flex-col sm:flex-row gap-2 mt-3 pt-3 border-t border-border min-w-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => actions.openCharacterPreview(character)}
                disabled={(!character.thumbnailUrl && !character.imageUrl) || !!character.generationError}
                className="w-full sm:flex-1 min-w-0"
              >
                <Eye className="w-3 h-3 mr-1" />
                {t('view')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const url = character.thumbnailUrl || character.imageUrl
                  const key = `character-${character.id || index}`
                  actions.handleDownloadFile(url, `${character.name || 'character'}.png`, key)
                }}
                disabled={(!character.thumbnailUrl && !character.imageUrl) || !!character.generationError}
                className="w-full sm:flex-1 min-w-0"
              >
                {downloadingKey === `character-${character.id || index}` ? (
                  <>
                    <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                    {t('downloading')}
                  </>
                ) : (
                  <>
                    <Download className="w-3 h-3 mr-1" />
                    {t('download')}
                  </>
                )}
              </Button>
              {/* 单个主角编辑按钮 */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => actions.handleStartEditCharacter(character)}
                disabled={workflowLoading}
                className="w-full sm:flex-1 min-w-0"
              >
                <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a8 8 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                  />
                </svg>
                {t('edit')}
              </Button>
              {/* 重新生成按钮：即使生成失败也显示，只在工作流加载时或暂停时禁用 */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => actions.handleShowRegenerateCharacterDialog(character)}
                disabled={workflowLoading || isRegeneratingCharacterId === character.id || workflowPaused}
                className="w-full sm:flex-1 min-w-0"
                title={workflowPaused ? t('pauseWorkflow') : ''}
              >
                <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
                {t('regenerate')}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
