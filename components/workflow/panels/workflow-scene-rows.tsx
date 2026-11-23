"use client"

import { useTranslations } from 'next-intl'

import { useWorkflow } from '../workflow-context'
import { WorkflowStepSceneVideo } from '../steps/workflow-step-scene-video'
import { WorkflowStepStoryboard } from '../steps/workflow-step-storyboard'

/**
 * 场景行容器。
 *
 * 每个剧情一行三栏：剧情详情 + 分镜图（步骤3） + 剧情视频（步骤4）。
 * 步骤 3 / 4 的具体渲染委托给各自的步骤组件，这里只负责组合。
 */
export function WorkflowSceneRows() {
  const t = useTranslations('operate')
  const { state } = useWorkflow()
  const { scriptData, characterData, storyboardImages, sceneVideos, workflowStep } = state

  if (!scriptData?.scenes || scriptData.scenes.length === 0) return null
  if (!(storyboardImages.length > 0 || sceneVideos.length > 0 || workflowStep === 'storyboard')) return null

  return (
    <div className="p-3 md:p-4 rounded-lg bg-muted/50 border border-border space-y-3">
      <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
        <span className="text-lg">🎞️</span>
        <span>{t('scriptAndVideo')}</span>
      </h3>
      <div className="space-y-3">
        {scriptData.scenes.map((scene: any, index: number) => {
          // 优先使用 characterIds 数组匹配，兼容旧逻辑作为后备
          const protagonists = (characterData || []).filter((char: any) => {
            // 方案1：直接匹配 characterIds（最可靠）
            if (Array.isArray(scene.characterIds) && scene.characterIds.includes(char.id)) {
              return true
            }
            // 方案2：匹配 plot 中的名称（后备方案，需完全匹配）
            return (
              (scene.plot && char.name && scene.plot.includes(char.name)) ||
              (scene.visualElements &&
                Array.isArray(scene.visualElements) &&
                scene.visualElements.some((el: any) => el.type === 'character' && el.name === char.name))
            )
          })

          const sv = sceneVideos.find((v: any) => v?.sceneIndex === index) || sceneVideos?.[index]
          const sb = storyboardImages.find((s: any) => s?.sceneIndex === index) || storyboardImages?.[index]
          const aspectRatioValue = sv?.aspectRatio || sb?.aspectRatio || scene.aspectRatio
          const durationValue = sv?.duration || scene.duration

          return (
            <div key={scene.id || index} className="p-3 md:p-4 rounded-md bg-background/50 border border-border">
              <div className="flex flex-col md:flex-row gap-3">
                {/* 第一栏：剧情详情 + 引用主角 */}
                <div className="w-full md:w-1/4 min-w-0">
                  <div className="p-3 bg-background/50 border border-border rounded-md h-full">
                    <h4 className="text-sm font-medium mb-1">
                      {t('sceneWithIndex', { index: index + 1 })}
                      <span className="text-xs font-normal text-muted-foreground ml-2">
                        {t('aspectRatioAndDuration', {
                          ratio: aspectRatioValue || '—',
                          duration: durationValue ? `${durationValue}秒` : '—',
                        })}
                      </span>
                    </h4>
                    <div className="text-xs text-muted-foreground">
                      {scene.plot || <span className="text-muted-foreground">{t('noPlotDescription')}</span>}
                    </div>

                    {protagonists.length > 0 && (
                      <div className="mt-3">
                        <div className="font-medium text-xs mb-1">{t('referencedCharacters')}</div>
                        <div className="flex flex-wrap gap-3">
                          {protagonists.map((p: any, i: number) => (
                            <div key={p.id || i} className="flex items-center gap-2 text-xs">
                              {p.thumbnailUrl || p.imageUrl ? (
                                <img
                                  src={p.thumbnailUrl || p.imageUrl}
                                  alt={p.name}
                                  className="w-6 h-6 md:w-8 md:h-8 rounded"
                                />
                              ) : (
                                <div className="w-6 h-6 md:w-8 md:h-8 rounded bg-muted" />
                              )}
                              <div>{p.name}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* 第二栏：分镜图（步骤3） */}
                <div className="w-full md:flex-1 min-w-0">
                  <WorkflowStepStoryboard index={index} />
                </div>

                {/* 第三栏：剧情视频（步骤4） */}
                <div className="w-full md:flex-1 min-w-0">
                  <WorkflowStepSceneVideo index={index} />
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
