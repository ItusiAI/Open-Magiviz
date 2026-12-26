"use client"

import {
  FolderOpen,
  HardDrive,
  Link,
  Loader2,
  Music,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Video,
  X,
} from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useSession } from 'next-auth/react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'

import {
  FIRST_LAST_FRAME_UNSUPPORTED_MODELS,
  MAX_CHARACTERS,
  MEDIA_COMPATIBLE_MODELS,
  VIDEO_MODEL_MAP,
  VIDEO_STYLE_MAP,
  formatBytes,
} from '../workflow-constants'
import { useWorkflow } from '../workflow-context'

/**
 * 输入面板。
 *
 * 包含：已上传/远端素材缩略图、文本域、上传按钮、参数设置面板与生成按钮。
 */
export function WorkflowInputPanel({ placeholderText }: { placeholderText: string }) {
  const t = useTranslations('operate')
  const { status } = useSession()
  const { state, actions, setters, refs } = useWorkflow()
  const {
    message,
    uploadingItems,
    aspectRatio,
    duration,
    videoModel,
    generationMode,
    videoStyle,
    storageLimitInfo,
    showUploadPopover,
    showSettingsPopover,
    isGenerating,
  } = state

  const completed = uploadingItems.filter(item => item.status === 'done' && item.url)
  const characterCount = message.length
  const isNearLimit = characterCount > MAX_CHARACTERS * 0.9
  const hasVideo = uploadingItems.some((it) => it.type === 'video')
  const hasAudio = uploadingItems.some((it) => it.type === 'audio')
  const hasMedia = hasVideo || hasAudio
  const firstLastFrameDisabled = FIRST_LAST_FRAME_UNSUPPORTED_MODELS.includes(videoModel)

  return (
    <div
      className={cn(
        'rounded-[28px]',
        'max-w-2xl mx-auto',
        'bg-background/95 backdrop-blur-md border border-border',
        'px-6 py-8',
        'focus-within:ring-2 focus-within:ring-primary/20',
        'transition-all duration-300',
        'shadow-2xl shadow-primary/5',
      )}
    >
      {uploadingItems.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {/* 上传中的缩略图 */}
          {uploadingItems
            .filter((it) => it.status !== 'done')
            .map((it) => (
              <div
                key={`upload-${it.id}`}
                className="relative w-20 h-20 rounded-lg border bg-muted overflow-hidden group cursor-pointer"
                onClick={() => (it.url ? actions.openPreview(it.url) : setters.setPreviewImage(it.localUrl))}
              >
                {it.type === 'audio' ? (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-purple-500/20 to-pink-500/20 text-foreground">
                    <Music className="w-7 h-7" />
                    <span className="text-[10px] mt-1 px-1 truncate max-w-full">{it.filename}</span>
                  </div>
                ) : it.type === 'video' ? (
                  <video
                    src={it.url || it.localUrl}
                    muted
                    playsInline
                    className="w-full h-full object-cover transition-transform group-hover:scale-105 opacity-90"
                  />
                ) : (
                  <img
                    src={it.url || it.localUrl || '/placeholder.svg'}
                    alt={t('preview', { index: 1 })}
                    className="w-full h-full object-cover transition-transform group-hover:scale-105 opacity-90"
                  />
                )}
                {it.status === 'uploading' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                    <Loader2 className="w-5 h-5 animate-spin text-white" />
                  </div>
                )}
                {it.status === 'error' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-xs">
                    {t('uploadError') ?? 'Upload failed'}
                  </div>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    actions.removeUpload(it.id)
                  }}
                  className="absolute top-1 right-1 w-5 h-5 bg-background/80 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

          {/* 远端已上传缩略图 */}
          {completed.filter(item => item.type === 'image').map(({ id, url }, index) => (
            <div
              key={id}
              className="relative w-20 h-20 rounded-lg border bg-muted overflow-hidden group cursor-pointer"
              onClick={() => actions.openPreviewAt(index)}
            >
              <img
                src={url || '/placeholder.svg'}
                alt={t('preview', { index: index + 1 })}
                className="w-full h-full object-cover transition-transform group-hover:scale-105"
              />
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  actions.removeUpload(id)
                }}
                className="absolute top-1 right-1 w-5 h-5 bg-background/80 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          {/* 已上传的视频缩略图 */}
          {completed.filter(item => item.type === 'video').map(({ id, url }) => (
            <div key={id} className="relative w-20 h-20 rounded-lg border bg-muted overflow-hidden group">
              <video
                src={url}
                muted
                playsInline
                className="w-full h-full object-cover transition-transform group-hover:scale-105"
              />
              <div className="absolute top-1 left-1 px-1.5 py-0.5 text-[10px] rounded bg-primary text-primary-foreground flex items-center gap-0.5">
                <Video className="w-2.5 h-2.5" />
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  actions.removeUpload(id)
                }}
                className="absolute top-1 right-1 w-5 h-5 bg-background/80 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          {/* 已上传的音频缩略图 */}
          {completed.filter(item => item.type === 'audio').map(({ id, url }) => (
            <div key={id} className="relative w-20 h-20 rounded-lg border bg-muted overflow-hidden group">
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-purple-500/20 to-pink-500/20 text-foreground">
                <Music className="w-7 h-7" />
              </div>
              <div className="absolute top-1 left-1 px-1.5 py-0.5 text-[10px] rounded bg-primary text-primary-foreground flex items-center gap-0.5">
                <Music className="w-2.5 h-2.5" />
              </div>
              <button
                onClick={(e) => {
                  e.stopPropagation()
                  actions.removeUpload(id)
                }}
                className="absolute top-1 right-1 w-5 h-5 bg-background/80 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-destructive hover:text-destructive-foreground"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 输入框 */}
      <textarea
        ref={refs.textareaRef}
        value={message}
        onChange={(e) => {
          if (e.target.value.length <= MAX_CHARACTERS) {
            setters.setMessage(e.target.value)
          }
        }}
        onKeyDown={actions.handleKeyDown}
        placeholder={placeholderText}
        rows={1}
        className={cn(
          'w-full bg-transparent',
          'text-foreground placeholder:text-muted-foreground placeholder:text-sm',
          'resize-none outline-none',
          'text-base leading-7',
          'max-h-32 overflow-y-auto',
          'mb-4',
          'placeholder:whitespace-normal placeholder:break-words',
        )}
        style={{
          minHeight: '48px',
          height: 'auto',
        }}
        onInput={(e) => {
          const target = e.target as HTMLTextAreaElement
          target.style.height = 'auto'
          target.style.height = target.scrollHeight + 'px'
        }}
        onPaste={actions.handlePaste}
      />

      {characterCount > 0 && (
        <div className="mb-3 flex justify-end">
          <span className={cn('text-xs transition-colors', isNearLimit ? 'text-destructive' : 'text-muted-foreground')}>
            {characterCount} / {MAX_CHARACTERS}
          </span>
        </div>
      )}

      <div className="flex flex-row items-center gap-3 overflow-x-auto whitespace-nowrap">
        {/* 上传按钮 */}
        <Popover open={showUploadPopover} onOpenChange={setters.setShowUploadPopover}>
          <PopoverTrigger asChild>
            <button
              className={cn(
                'w-10 h-10 rounded-full flex-shrink-0',
                'hover:bg-primary hover:shadow-lg hover:shadow-primary/20',
                'transition-all duration-200',
                'flex items-center justify-center',
              )}
              aria-label={t('addImage')}
              onClick={async () => {
                if (status !== 'authenticated') {
                  setters.setIsSignInDialogOpen(true)
                  return
                }
                // 打开时刷新存储空间信息
                const info = await actions.fetchStorageInfo()
                if (info) {
                  setters.setStorageLimitInfo({
                    usedStorage: info.usedStorage,
                    storageLimit: info.storageLimit,
                    availableStorage: info.availableStorage,
                  })
                }
                setters.setShowUploadPopover(true)
              }}
            >
              <Plus className="w-5 h-5 text-muted-foreground hover:text-white transition-colors" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            sideOffset={12}
            avoidCollisions={true}
            className="w-full md:w-64 p-3"
            align="start"
          >
            <div className="space-y-3">
              {/* 存储空间使用情况 */}
              <div className="bg-muted/50 rounded-lg p-2 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>{t('storageUsed') || '存储空间'}</span>
                  </div>
                  <span className="font-medium">
                    {storageLimitInfo
                      ? `${formatBytes(storageLimitInfo.usedStorage)} / ${formatBytes(storageLimitInfo.storageLimit)}`
                      : '...'}
                  </span>
                </div>
                <Progress
                  value={
                    storageLimitInfo && storageLimitInfo.storageLimit > 0
                      ? (storageLimitInfo.usedStorage / storageLimitInfo.storageLimit) * 100
                      : 0
                  }
                  className="h-1.5"
                />
              </div>

              <p className="text-xs text-muted-foreground px-1 text-center">
                {t('uploadFileTypeTip', { limit: Math.round(actions.getFileSizeLimit() / (1024 * 1024)) })}
              </p>
              <button
                onClick={() => {
                  setters.setShowUploadPopover(false)
                  refs.fileInputRef.current?.click()
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-primary hover:text-primary-foreground border border-border hover:border-primary transition-all duration-200"
              >
                <Upload className="w-4 h-4" />
                {t('upload')}
              </button>
              <button
                onClick={() => {
                  setters.setShowUploadPopover(false)
                  setters.setShowLibraryDialog(true)
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-primary hover:text-primary-foreground border border-border hover:border-primary transition-all duration-200"
              >
                <FolderOpen className="w-4 h-4" />
                {t('selectFromLibrary') || '从素材库选择'}
              </button>
              <button
                onClick={() => {
                  setters.setShowUploadPopover(false)
                  setters.setShowLinkInput(true)
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm rounded-lg hover:bg-primary hover:text-primary-foreground border border-border hover:border-primary transition-all duration-200"
              >
                <Link className="w-4 h-4" />
                {t('inputLink')}
              </button>
            </div>
          </PopoverContent>
        </Popover>
        <input
          ref={refs.fileInputRef}
          type="file"
          accept="image/*,audio/*,video/*"
          multiple
          onChange={actions.handleFileSelect}
          className="hidden"
        />

        {/* 参数设置面板 */}
        <Popover open={showSettingsPopover} onOpenChange={setters.setShowSettingsPopover}>
          <PopoverTrigger asChild>
            <button
              className="w-auto min-w-[100px] h-9 px-3 rounded-full border border-border bg-background hover:bg-background/80 hover:border-primary/40 hover:shadow-md transition-all duration-200 flex items-center gap-1 flex-shrink-0 justify-center"
              aria-label={t('params')}
            >
              <SlidersHorizontal className="w-4 h-4 text-primary flex-shrink-0" />
              <span className="hidden md:inline text-sm font-medium flex-1 text-center whitespace-nowrap">
                {videoModel !== 'auto'
                  ? t(VIDEO_MODEL_MAP[videoModel] as any)
                  : videoStyle !== 'auto'
                    ? t(VIDEO_STYLE_MAP[videoStyle] as any)
                    : t('params')}
                {videoStyle !== 'auto' && videoModel !== 'auto' && ` · ${t(VIDEO_STYLE_MAP[videoStyle] as any)}`}
                {aspectRatio && ` · ${aspectRatio}`}
                {duration !== 'auto' && ` · ${duration}s`}
              </span>
              <span className="md:hidden text-sm font-medium text-primary">{t('params')}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            side="bottom"
            sideOffset={12}
            avoidCollisions={true}
            className="w-80 p-4 max-h-[50vh] overflow-y-auto"
            align="start"
          >
            <div className="space-y-4">
              {/* 视频模型 */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">{t('videoModel')}</label>
                {hasMedia && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{t('videoModelMediaLockedHint')}</p>
                )}
                <div className="flex flex-wrap gap-1">
                  {[
                    { key: 'auto', label: t('videoModelAuto') },
                    { key: 'seedance25', label: t(VIDEO_MODEL_MAP.seedance25 as any) },
                    { key: 'seedance25Flash', label: t(VIDEO_MODEL_MAP.seedance25Flash as any) },
                    { key: 'seedance2Fast', label: t(VIDEO_MODEL_MAP.seedance2Fast as any) },
                    { key: 'seedance2Mini', label: t(VIDEO_MODEL_MAP.seedance2Mini as any) },
                    { key: 'seedance2', label: t(VIDEO_MODEL_MAP.seedance2 as any) },
                    { key: 'kling3', label: t(VIDEO_MODEL_MAP.kling3 as any) },
                    { key: 'kling4Flash', label: t(VIDEO_MODEL_MAP.kling4Flash as any) },
                    { key: 'kling45Preview', label: t(VIDEO_MODEL_MAP.kling45Preview as any) },
                    { key: 'happyWan', label: t(VIDEO_MODEL_MAP.happyWan as any) },
                    { key: 'happyWanPrime', label: t(VIDEO_MODEL_MAP.happyWanPrime as any) },
                    { key: 'wan30', label: t(VIDEO_MODEL_MAP.wan30 as any) },
                    { key: 'wan30Prime', label: t(VIDEO_MODEL_MAP.wan30Prime as any) },
                    { key: 'geminiOmni', label: t(VIDEO_MODEL_MAP.geminiOmni as any) },
                    { key: 'happyHorse', label: t(VIDEO_MODEL_MAP.happyHorse as any) },
                    { key: 'minimaxH3', label: t(VIDEO_MODEL_MAP.minimaxH3 as any) },
                  ].map((item) => {
                    const audioBlockedModel = (item.key === 'geminiOmni' || item.key === 'kling4Flash') && hasAudio
                    const disabled = (!MEDIA_COMPATIBLE_MODELS.includes(item.key) && hasMedia && item.key !== 'auto') || audioBlockedModel
                    return (
                      <button
                        key={item.key}
                        onClick={() => {
                          if (disabled) return
                          setters.setVideoModel(item.key)
                        }}
                        disabled={disabled}
                        title={disabled ? t('videoModelMediaLockedTooltip') : undefined}
                        className={cn(
                          'px-2.5 py-1 text-xs rounded-full border transition-all duration-200',
                          videoModel === item.key
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'border-border bg-background hover:border-primary',
                          disabled && 'opacity-40 cursor-not-allowed hover:border-border',
                        )}
                      >
                        {item.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* 生成模式 */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">{t('generationMode')}</label>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => setters.setGenerationMode('auto')}
                    className={cn(
                      'px-3 py-1 text-xs rounded-full border transition-all duration-200',
                      generationMode === 'auto'
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'border-border bg-background hover:border-primary',
                    )}
                  >
                    {t('generationModeAuto')}
                  </button>
                  <button
                    onClick={() => !firstLastFrameDisabled && setters.setGenerationMode('first-last-frame')}
                    disabled={firstLastFrameDisabled}
                    className={cn(
                      'px-3 py-1 text-xs rounded-full border transition-all duration-200',
                      firstLastFrameDisabled
                        ? 'bg-muted text-muted-foreground border-muted cursor-not-allowed opacity-50'
                        : generationMode === 'first-last-frame'
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'border-border bg-background hover:border-primary',
                    )}
                  >
                    {t('generationModeFirstLast')}
                  </button>
                </div>
              </div>

              {/* 画面比例 */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">{t('aspectRatio')}</label>
                <div className="flex gap-1">
                  {['16:9', '9:16'].map((r) => (
                    <button
                      key={r}
                      onClick={() => setters.setAspectRatio(r)}
                      className={cn(
                        'px-2.5 py-1 text-xs rounded-full border transition-all duration-200',
                        aspectRatio === r
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'border-border bg-background hover:border-primary',
                      )}
                    >
                      {r === 'auto' ? t('auto') : r}
                    </button>
                  ))}
                </div>
              </div>

              {/* 时长 */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">{t('duration')}</label>
                <div className="flex gap-1">
                  {['auto', '15', '30', '60'].map((r) => (
                    <button
                      key={r}
                      onClick={() => setters.setDuration(r)}
                      className={cn(
                        'px-2.5 py-1 text-xs rounded-full border transition-all duration-200',
                        duration === r
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'border-border bg-background hover:border-primary',
                      )}
                    >
                      {r === 'auto' ? t('auto') : `${r}${t('seconds')}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* 视频风格 */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">{t('videoStyle')}</label>
                <div className="flex flex-wrap gap-1">
                  {Object.entries(VIDEO_STYLE_MAP).map(([key, translationKey]) => (
                    <button
                      key={key}
                      onClick={() => setters.setVideoStyle(key)}
                      className={cn(
                        'px-2.5 py-1 text-xs rounded-full border transition-all duration-200',
                        videoStyle === key
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'border-border bg-background hover:border-primary',
                      )}
                    >
                      {t(translationKey as any)}
                    </button>
                  ))}
                </div>
              </div>

              {/* 当前选择 */}
              <div className="pt-2 border-t border-border">
                <div className="text-xs text-muted-foreground mb-1.5">{t('currentSelection')}</div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-full bg-primary/10 text-primary border border-primary/20">
                    {t('videoModel')}: {videoModel === 'auto' ? t('videoModelAuto') : t(VIDEO_MODEL_MAP[videoModel] as any)}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-full bg-primary/10 text-primary border border-primary/20">
                    {t('generationMode')}: {generationMode === 'auto' ? t('generationModeAuto') : t('generationModeFirstLast')}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-full bg-primary/10 text-primary border border-primary/20">
                    {t('aspectRatio')}: {aspectRatio}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-full bg-primary/10 text-primary border border-primary/20">
                    {t('duration')}: {duration === 'auto' ? t('auto') : `${duration}${t('seconds')}`}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-full bg-primary/10 text-primary border border-primary/20">
                    {t('videoStyle')}: {t(VIDEO_STYLE_MAP[videoStyle] as any)}
                  </span>
                </div>
              </div>
            </div>
          </PopoverContent>
        </Popover>

        {/* 右侧按钮组 */}
        <div className="flex flex-row items-center gap-2 md:ml-auto w-full md:w-auto overflow-x-auto whitespace-nowrap">
          {/* 生成按钮 */}
          <Button
            onClick={actions.handleSend}
            disabled={(!message.trim() && !uploadingItems.some(item => item.type === 'image')) || isGenerating}
            className={cn(
              'inline-flex w-10 h-10 md:w-auto md:px-6 md:py-2 rounded-full flex-shrink-0 ml-auto md:ml-0',
              'bg-primary hover:bg-primary/90',
              'disabled:opacity-50 disabled:cursor-not-allowed',
              'transition-all',
              'shadow-lg shadow-primary/20',
              'flex items-center justify-center gap-2',
            )}
            aria-label={t('sendMessage')}
          >
            {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span className="hidden md:inline text-sm font-medium">
              {isGenerating ? t('generating') : t('applyEdit')}
            </span>
          </Button>
        </div>
      </div>
    </div>
  )
}
