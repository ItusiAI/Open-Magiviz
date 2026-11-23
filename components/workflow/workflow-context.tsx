"use client"

import { createContext, useContext } from 'react'

import type {
  WorkflowCharacter,
  WorkflowFrameType,
  WorkflowScene,
  WorkflowSceneVideo,
  WorkflowScript,
  WorkflowStep,
  WorkflowStorageInfo,
  WorkflowStoryboard,
  WorkflowUploadingItem,
  WorkflowVideo,
} from './workflow-types'

/** 购买弹窗类型：积分不足 or 订阅不足 */
export type WorkflowPurchaseType = 'points' | 'subscription'

/** 编辑模式：图片 or 提示词（互斥） */
export type WorkflowEditMode = 'none' | 'image' | 'prompt'

/**
 * 工作流状态。
 *
 * 原先这些分散在 operate.tsx 的 40+ 个 useState 中，这里集中成一份契约，
 * 供各步骤组件通过 useWorkflow() 读取。
 */
export interface WorkflowState {
  // ---- 工作流进度 ----
  workflowStep: WorkflowStep
  workflowLoading: boolean
  workflowError: string | null
  workflowPaused: boolean
  isGenerating: boolean

  // ---- 各步骤产物 ----
  scriptData: WorkflowScript | null
  characterData: WorkflowCharacter[]
  storyboardImages: WorkflowStoryboard[]
  sceneVideos: WorkflowSceneVideo[]
  videoData: WorkflowVideo | null

  // ---- 项目 ----
  currentProjectId: string | null

  // ---- 编辑状态 ----
  isEditingScript: boolean
  editedScriptData: WorkflowScript | null
  isEditingCharacter: boolean
  editedCharacterData: WorkflowCharacter | null
  isEditingSceneVideo: boolean
  editingSceneVideoIndex: number | null
  editedSceneVideoData: WorkflowSceneVideo | null
  isEditingStoryboard: boolean
  editingStoryboardIndex: number | null
  editedStoryboardData: WorkflowStoryboard | null
  editingFrameType: WorkflowFrameType | null
  characterEditMode: WorkflowEditMode
  storyboardEditMode: WorkflowEditMode

  // ---- 重新生成 / 上传 / 下载 状态 ----
  isRegeneratingStoryboard: number | null
  isRegeneratingSceneVideo: number | null
  isRegeneratingCharacterId: string | null
  isUploadingCharacterImage: boolean
  isUploadingStoryboardImage: boolean
  characterImageFile: File | null
  storyboardImageFile: File | null
  downloadingKey: string | null
  downloadProgress: number | null
  storyboardCarouselPositions: { [index: number]: WorkflowFrameType }

  // ---- 弹窗开关 ----
  showScriptPreview: boolean
  showCharacterPreview: boolean
  showStoryboardPreview: boolean
  showSceneVideoPreview: boolean
  showRegenerateCharacterDialog: boolean
  showSaveEditCharacterDialog: boolean
  showRegenerateStoryboardDialog: boolean
  showSaveEditStoryboardDialog: boolean
  showRegenerateScriptDialog: boolean
  showRegenerateSceneVideoDialog: boolean
  showSaveEditSceneVideoDialog: boolean
  showLibraryDialog: boolean
  showLinkInput: boolean
  showPurchaseDialog: boolean
  showPricingInline: boolean
  showFileSizeLimitDialog: boolean
  showStorageLimitDialog: boolean
  showMediaValidationDialog: boolean

  // ---- 弹窗数据 ----
  characterToRegenerate: WorkflowCharacter | null
  storyboardToRegenerate: number | null
  sceneVideoToRegenerate: number | null
  mediaValidationMessage: string
  fileSizeLimitMB: number
  storageLimitInfo: WorkflowStorageInfo | null
  purchaseDialogType: WorkflowPurchaseType
  currentPoints: number | null

  // ---- 输入区 ----
  message: string
  imageUrls: string[]
  uploadingItems: WorkflowUploadingItem[]
  videoUrls: string[]
  audioUrls: string[]
  previewImage: string | null
  previewIndex: number | null
  aspectRatio: string
  duration: string
  videoModel: string
  generationMode: string
  videoStyle: string
  linkInput: string
  showUploadPopover: boolean
  showSettingsPopover: boolean
  showInputBox: boolean
}

/**
 * 工作流动作。
 *
 * 所有方法都从 operate.tsx 的内联函数搬过来，签名保持不变，
 * 因此调用方（各步骤组件）行为与拆分前完全一致。
 */
export interface WorkflowActions {
  // 打开预览弹窗
  openScriptPreview: () => void
  openCharacterPreview: (character: WorkflowCharacter) => void
  openStoryboardPreview: (index: number) => void
  openSceneVideoPreview: (index: number) => void

  // 剧情
  handleShowRegenerateScriptDialog: () => void
  handleConfirmRegenerateScript: () => Promise<void>

  // 主角
  handleShowRegenerateCharacterDialog: (character: WorkflowCharacter) => void
  handleConfirmRegenerateCharacter: () => Promise<void>
  handleStartEditCharacter: (character?: WorkflowCharacter) => void
  handleShowSaveEditCharacterDialog: () => void
  handleConfirmSaveEditedCharacter: () => Promise<void>
  handleCancelEditCharacter: () => void
  handleCharacterImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>
  handleCharacterImagePaste: (e: React.ClipboardEvent) => Promise<void>

  // 分镜图
  handleShowRegenerateStoryboardDialog: (index: number) => void
  handleShowRegenerateSingleFrame: (index: number, frameType: WorkflowFrameType) => void
  regenerateSingleFrame: (index: number, frameType: WorkflowFrameType) => Promise<void>
  handleConfirmRegenerateStoryboard: () => Promise<void>
  handleStartEditStoryboard: (index: number, frameType?: WorkflowFrameType) => void
  handleShowSaveEditStoryboardDialog: () => void
  handleConfirmSaveEditedStoryboard: () => Promise<void>
  handleCancelEditStoryboard: () => void
  handleStoryboardImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>
  handleStoryboardImagePaste: (e: React.ClipboardEvent) => Promise<void>

  // 剧情视频
  handleShowRegenerateSceneVideoDialog: (index: number) => void
  handleConfirmRegenerateSceneVideo: () => Promise<void>
  handleStartEditSceneVideo: (index: number) => void
  handleShowSaveEditSceneVideoDialog: () => void
  handleConfirmSaveEditedSceneVideo: () => Promise<void>
  handleCancelEditSceneVideo: () => void

  // 下载
  handleDownloadFile: (url?: string, filename?: string, key?: string) => Promise<void>

  // 打开订阅/升级弹窗（复用页面底部的 PricingDialog 触发器）
  openUpgradeDialog: () => void

  // 工作流控制
  handlePauseResumeWorkflow: () => Promise<void>
  handleResumeContinue: () => void

  // 输入区
  setStoryboardCarouselPosition: (index: number, position: WorkflowFrameType) => void
  handleAddLink: () => void
  handleLinkInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  handlePaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void
  handleKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void
  handleSend: () => Promise<void>
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void
  addImageUrl: (url: string) => void
  removeUpload: (id: string) => void
  openPreviewAt: (index: number) => void
  openPreview: (url: string) => void
  closePreview: () => void
  fetchStorageInfo: () => Promise<{ usedStorage: number; storageLimit: number; availableStorage: number } | null>
  getFileSizeLimit: () => number
}

/**
 * 工作流状态 setter 集合。
 *
 * 弹窗类组件需要直接开关自身与兄弟弹窗（例如「关闭提示弹窗 → 触发订阅弹窗」），
 * 这些 setter 通过这里暴露，避免为每个开关单独包一层 action。
 */
export interface WorkflowSetters {
  // 剧情 / 脚本
  setIsEditingScript: React.Dispatch<React.SetStateAction<boolean>>
  setEditedScriptData: React.Dispatch<React.SetStateAction<WorkflowScript | null>>
  setShowScriptPreview: React.Dispatch<React.SetStateAction<boolean>>

  // 主角
  setIsEditingCharacter: React.Dispatch<React.SetStateAction<boolean>>
  setEditedCharacterData: React.Dispatch<React.SetStateAction<WorkflowCharacter | null>>
  setCharacterEditMode: React.Dispatch<React.SetStateAction<WorkflowEditMode>>
  setCharacterImageFile: React.Dispatch<React.SetStateAction<File | null>>
  setShowCharacterPreview: React.Dispatch<React.SetStateAction<boolean>>

  // 分镜图
  setIsEditingStoryboard: React.Dispatch<React.SetStateAction<boolean>>
  setEditingStoryboardIndex: React.Dispatch<React.SetStateAction<number | null>>
  setEditedStoryboardData: React.Dispatch<React.SetStateAction<WorkflowStoryboard | null>>
  setStoryboardEditMode: React.Dispatch<React.SetStateAction<WorkflowEditMode>>
  setStoryboardImageFile: React.Dispatch<React.SetStateAction<File | null>>
  setShowStoryboardPreview: React.Dispatch<React.SetStateAction<boolean>>

  // 剧情视频
  setIsEditingSceneVideo: React.Dispatch<React.SetStateAction<boolean>>
  setEditingSceneVideoIndex: React.Dispatch<React.SetStateAction<number | null>>
  setEditedSceneVideoData: React.Dispatch<React.SetStateAction<WorkflowSceneVideo | null>>
  setShowSceneVideoPreview: React.Dispatch<React.SetStateAction<boolean>>

  // 确认类弹窗
  setShowRegenerateCharacterDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowSaveEditCharacterDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowRegenerateStoryboardDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowSaveEditStoryboardDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowRegenerateScriptDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowRegenerateSceneVideoDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowSaveEditSceneVideoDialog: React.Dispatch<React.SetStateAction<boolean>>

  // 购买 / 限制类弹窗
  setShowPurchaseDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowPricingInline: React.Dispatch<React.SetStateAction<boolean>>
  setShowFileSizeLimitDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowStorageLimitDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowMediaValidationDialog: React.Dispatch<React.SetStateAction<boolean>>
  setMediaValidationMessage: React.Dispatch<React.SetStateAction<string>>
  setShowLibraryDialog: React.Dispatch<React.SetStateAction<boolean>>

  // 链接输入
  setShowLinkInput: React.Dispatch<React.SetStateAction<boolean>>
  setLinkInput: React.Dispatch<React.SetStateAction<string>>

  // 输入区
  setMessage: React.Dispatch<React.SetStateAction<string>>
  setPreviewImage: React.Dispatch<React.SetStateAction<string | null>>
  setPreviewIndex: React.Dispatch<React.SetStateAction<number | null>>
  setAspectRatio: React.Dispatch<React.SetStateAction<string>>
  setDuration: React.Dispatch<React.SetStateAction<string>>
  setVideoModel: React.Dispatch<React.SetStateAction<string>>
  setGenerationMode: React.Dispatch<React.SetStateAction<string>>
  setVideoStyle: React.Dispatch<React.SetStateAction<string>>
  setShowUploadPopover: React.Dispatch<React.SetStateAction<boolean>>
  setShowSettingsPopover: React.Dispatch<React.SetStateAction<boolean>>
  setStorageLimitInfo: React.Dispatch<
    React.SetStateAction<{ usedStorage: number; storageLimit: number; availableStorage: number } | null>
  >
  setIsSignInDialogOpen: React.Dispatch<React.SetStateAction<boolean>>
}

/** 弹窗内部使用的 DOM ref */
export interface WorkflowRefs {
  /** 主角图片文件输入 */
  characterImageInputRef: React.RefObject<HTMLInputElement | null>
  /** 分镜图文件输入 */
  storyboardImageInputRef: React.RefObject<HTMLInputElement | null>
  /** 页面底部订阅弹窗的触发器 */
  pricingDialogTriggerRef: React.RefObject<HTMLButtonElement | null>
  /** 输入区文件选择 */
  fileInputRef: React.RefObject<HTMLInputElement | null>
  /** 输入区文本域 */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
}

/** Context 值：状态 + 动作 */
export interface WorkflowContextValue {
  state: WorkflowState
  actions: WorkflowActions
  setters: WorkflowSetters
  refs: WorkflowRefs
}

const WorkflowContext = createContext<WorkflowContextValue | null>(null)

export const WorkflowProvider = WorkflowContext.Provider

/** 读取工作流状态与动作 */
export function useWorkflow(): WorkflowContextValue {
  const ctx = useContext(WorkflowContext)
  if (!ctx) {
    throw new Error('useWorkflow 必须在 WorkflowProvider 内部使用')
  }
  return ctx
}

/** 仅读取工作流状态 */
export function useWorkflowState(): WorkflowState {
  return useWorkflow().state
}

/** 仅读取工作流动作 */
export function useWorkflowActions(): WorkflowActions {
  return useWorkflow().actions
}

export type { WorkflowScene }
