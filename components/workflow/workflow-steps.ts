import type { WorkflowStep } from './workflow-types'

/**
 * 工作流步骤常量表。
 *
 * 步骤顺序即生成顺序：剧情 → 主角 → 分镜图 → 剧情视频 → 完整视频。
 * `key` 用于 i18n（messages/*.json 中的 operate.workflow.stepN），
 * `countKey` 用于带数量的标题（operate.generateXxxWithCount）。
 */
export interface WorkflowStepMeta {
  /** 步骤标识 */
  step: WorkflowStep
  /** 序号（从 1 开始） */
  order: number
  /** i18n key：operate.workflow.stepN */
  labelKey: string
  /** 带数量的标题 key：operate.generateXxxWithCount */
  countKey: string
}

export const WORKFLOW_STEPS: WorkflowStepMeta[] = [
  { step: 'script', order: 1, labelKey: 'step1', countKey: 'generateScriptWithCount' },
  { step: 'character', order: 2, labelKey: 'step2', countKey: 'generateCharacterWithCount' },
  { step: 'storyboard', order: 3, labelKey: 'step3', countKey: 'generateStoryboardWithCount' },
  { step: 'scenes', order: 4, labelKey: 'step4', countKey: 'generateSceneVideoWithCount' },
  { step: 'video', order: 5, labelKey: 'step5', countKey: 'step5' },
]

/** 顺序执行的步骤（不含 idle） */
export const WORKFLOW_STEP_SEQUENCE: WorkflowStep[] = WORKFLOW_STEPS.map((s) => s.step)

/** 按步骤取元信息 */
export function getWorkflowStepMeta(step: WorkflowStep): WorkflowStepMeta | undefined {
  return WORKFLOW_STEPS.find((s) => s.step === step)
}

/** 判断某步骤是否在 idle 之后（即已启动工作流） */
export function isWorkflowStarted(step: WorkflowStep): boolean {
  return step !== 'idle'
}
