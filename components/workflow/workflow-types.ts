/**
 * 工作流共享类型定义
 *
 * 这些类型描述了五步工作流（剧情 → 主角 → 分镜图 → 剧情视频 → 完整视频）
 * 在各步骤之间流转的数据结构。原先这些数据在 operate.tsx 中全部是 `any`，
 * 这里做显式化，便于分步组件之间形成稳定的契约。
 */

/** 工作流步骤标识 */
export type WorkflowStep =
  | 'idle'
  | 'script'
  | 'character'
  | 'storyboard'
  | 'scenes'
  | 'video'

/** 首尾帧模式下的帧类型 */
export type WorkflowFrameType = 'first' | 'last'

/** 剧情中的一个场景 */
export interface WorkflowScene {
  id: number | string
  title?: string
  /** 剧情描述 */
  plot: string
  /** 场景旁白 */
  narration?: string
  /** 场景时长（秒） */
  duration: number
  aspectRatio?: string
  /** 分镜图提示词 */
  storyboardPrompt: string
  /** 剧情视频提示词 */
  sceneVideoPrompt: string
  visualElements?: any[]
  /** 该场景引用的角色 id 列表 */
  characterIds?: (number | string)[]
  storyboardCharacterImages?: any[]
  firstFramePrompt?: string
  lastFramePrompt?: string
  isGenerating?: boolean
}

/** 工作流剧情数据（步骤 1 产物） */
export interface WorkflowScript {
  title: string
  aspectRatio: string
  /** 所有场景时长之和（秒） */
  totalDuration: number
  scenes: WorkflowScene[]
  characters: WorkflowCharacter[]
  raw?: any
}

/** 主角数据（步骤 2 产物） */
export interface WorkflowCharacter {
  id: string
  name: string
  role?: string
  description?: string
  /** 生成提示词 */
  generationPrompt?: string
  /** 后端返回的下划线命名别名 */
  generation_prompt?: string
  /** 与 generationPrompt 保持同步的别名 */
  prompt?: string
  imageUrl?: string
  thumbnailUrl?: string
  personality?: string
  appearance?: string
  /** 生成失败时的错误信息 */
  generationError?: string
  isGenerating?: boolean
}

/** 分镜图数据（步骤 3 产物） */
export interface WorkflowStoryboard {
  /** 对应的场景下标 */
  sceneIndex?: number
  /** 普通模式下的图片地址 */
  url?: string
  /** 首尾帧模式下的首帧地址 */
  firstFrameUrl?: string
  /** 首尾帧模式下的尾帧地址 */
  lastFrameUrl?: string
  prompt?: string
  firstFramePrompt?: string
  lastFramePrompt?: string
  aspectRatio?: string
  error?: string
  isGenerating?: boolean
  /** 编辑态标记：正在编辑首帧 */
  isEditingFirstFrame?: boolean
  /** 编辑态标记：正在编辑尾帧 */
  isEditingLastFrame?: boolean
}

/** 剧情视频数据（步骤 4 产物） */
export interface WorkflowSceneVideo {
  /** 对应的场景下标 */
  sceneIndex?: number
  videoUrl?: string
  thumbnailUrl?: string
  prompt?: string
  duration?: number
  aspectRatio?: string
  error?: string
  isGenerating?: boolean
}

/** 完整视频数据（步骤 5 产物） */
export interface WorkflowVideo {
  url: string
  thumbnailUrl?: string
  duration?: number
  aspectRatio?: string
  fileSize?: string
}

/** 上传中的媒体条目 */
export interface WorkflowUploadingItem {
  id: string
  filename: string
  localUrl: string
  status: 'uploading' | 'done' | 'error'
  url?: string
  type: 'image' | 'audio' | 'video'
}

/** 存储空间信息 */
export interface WorkflowStorageInfo {
  usedStorage: number
  storageLimit: number
  availableStorage: number
}

/** 生成任务的类型（Pusher 通道用） */
export type WorkflowTaskType = 'character' | 'storyboard' | 'video' | 'compose'
