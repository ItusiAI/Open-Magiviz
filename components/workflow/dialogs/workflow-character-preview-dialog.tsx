"use client"

import { Loader2, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { useWorkflow } from '../workflow-context'

/**
 * 主角详情预览 / 编辑弹窗。
 *
 * 查看模式下展示图片与描述；编辑模式下允许替换图片（上传或粘贴）
 * 或修改生成提示词。
 */
export function WorkflowCharacterPreviewDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters, refs } = useWorkflow()
  const {
    showCharacterPreview,
    isEditingCharacter,
    editedCharacterData,
    isUploadingCharacterImage,
    characterEditMode,
  } = state

  return (
    <Dialog
      open={showCharacterPreview}
      onOpenChange={(open) => {
        setters.setShowCharacterPreview(open)
        if (!open) {
          setters.setIsEditingCharacter(false)
          setters.setEditedCharacterData(null)
          setters.setCharacterImageFile(null)
          setters.setCharacterEditMode('none')
        }
      }}
    >
      <DialogContent className="w-full max-w-2xl max-h-[80vh] overflow-y-auto p-4">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">
            {isEditingCharacter ? t('editCharacter') : t('characterDetails')}
          </DialogTitle>
        </DialogHeader>
        {editedCharacterData && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4">
              {/* 主角图片 */}
              <div className="flex-shrink-0">
                <div
                  className="relative w-40 h-40 sm:w-48 sm:h-48 rounded-lg overflow-hidden border bg-muted group"
                  onPaste={isUploadingCharacterImage ? undefined : actions.handleCharacterImagePaste}
                  tabIndex={0}
                >
                  {editedCharacterData?.thumbnailUrl || editedCharacterData?.imageUrl ? (
                    <img
                      src={editedCharacterData.thumbnailUrl || editedCharacterData.imageUrl}
                      alt={editedCharacterData?.name || 'character'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" className="w-16 h-16 text-muted-foreground">
                        <rect x="4" y="4" width="92" height="92" rx="8" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.06" />
                        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
                          <path d="M10 10 L90 90" opacity="0.12" />
                          <path d="M10 90 L90 10" opacity="0.08" />
                        </g>
                      </svg>
                    </div>
                  )}
                  {isUploadingCharacterImage && (
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                      <div className="flex flex-col items-center gap-1 text-white">
                        <Loader2 className="w-6 h-6 animate-spin" />
                        <span className="text-xs">{t('uploading')}</span>
                      </div>
                    </div>
                  )}
                  {!isUploadingCharacterImage && isEditingCharacter && (
                    <>
                      {/* 更换图片按钮 */}
                      <div
                        className={`absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center ${
                          characterEditMode === 'prompt' ? '!opacity-100' : ''
                        }`}
                      >
                        {characterEditMode === 'prompt' ? (
                          <div className="text-center">
                            <p className="text-xs text-white/80 mb-1">{t('promptSelected')}</p>
                            <Button size="sm" variant="secondary" onClick={() => setters.setCharacterEditMode('image')}>
                              {t('switchToImage')}
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => refs.characterImageInputRef.current?.click()}
                          >
                            <Upload className="w-3 h-3 mr-1" />
                            {t('changeImage')}
                          </Button>
                        )}
                      </div>

                      {/* 粘贴提示 */}
                      {characterEditMode !== 'prompt' && (
                        <div className="absolute bottom-2 left-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                          <div className="bg-black/60 backdrop-blur-sm rounded px-2 py-1">
                            <p className="text-xs text-white/80 text-center">{t('pasteImageHint')}</p>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* 隐藏的文件输入 */}
                {isEditingCharacter && (
                  <Input
                    type="file"
                    ref={refs.characterImageInputRef}
                    onChange={actions.handleCharacterImageUpload}
                    accept="image/*"
                    className="hidden"
                  />
                )}
              </div>

              {/* 主角信息 */}
              <div className="flex-1 space-y-3">
                <div>
                  {isEditingCharacter ? (
                    <Input
                      value={editedCharacterData?.name || ''}
                      disabled
                      className="text-lg font-bold mb-1 bg-muted/50 cursor-not-allowed"
                      placeholder={t('characterNamePlaceholder')}
                    />
                  ) : (
                    <h3 className="text-lg font-bold mb-1">{editedCharacterData.name}</h3>
                  )}
                </div>

                <div>
                  <p className="text-sm font-medium mb-1">{t('description')}</p>
                  {isEditingCharacter ? (
                    <Textarea
                      value={editedCharacterData?.description || ''}
                      disabled
                      className="text-sm min-h-[60px] bg-muted/50 cursor-not-allowed"
                      placeholder={t('characterDescriptionPlaceholder')}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">{editedCharacterData.description}</p>
                  )}
                </div>

                {/* Prompt 输入框 - 只有编辑模式才显示 */}
                {isEditingCharacter && (
                  <div>
                    <p className="text-sm font-medium mb-1">
                      {t('characterPrompt') || '提示词'}
                      {characterEditMode === 'image' && (
                        <span className="ml-2 text-xs text-muted-foreground">({t('imageSelected')})</span>
                      )}
                    </p>
                    <Textarea
                      value={editedCharacterData?.generationPrompt || editedCharacterData?.prompt || ''}
                      onChange={(e) => {
                        setters.setEditedCharacterData({
                          ...editedCharacterData,
                          generationPrompt: e.target.value,
                          prompt: e.target.value,
                        })
                        // 用户开始编辑 Prompt 时设置为 prompt 模式
                        if (characterEditMode !== 'image') {
                          setters.setCharacterEditMode('prompt')
                        }
                      }}
                      disabled={characterEditMode === 'image'}
                      className={`text-sm min-h-[80px] ${
                        characterEditMode === 'image' ? 'bg-muted/30 cursor-not-allowed' : ''
                      }`}
                      placeholder={
                        characterEditMode === 'image'
                          ? t('clearImageToEditPrompt')
                          : t('characterPromptPlaceholder') || '请输入生成主角图片的提示词...'
                      }
                    />
                  </div>
                )}
              </div>
            </div>

            {/* 操作按钮（移动端每行一个） */}
            <div className="flex flex-col sm:flex-row gap-2 pt-4 border-t border-border min-w-0">
              {isEditingCharacter ? (
                <>
                  <Button variant="outline" onClick={actions.handleCancelEditCharacter} className="w-full sm:flex-1 min-w-0">
                    {t('cancel')}
                  </Button>
                  <Button onClick={actions.handleShowSaveEditCharacterDialog} className="w-full sm:flex-1">
                    {t('saveChanges')}
                  </Button>
                </>
              ) : (
                <Button onClick={() => setters.setShowCharacterPreview(false)} className="w-full sm:flex-1">
                  {t('close')}
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
