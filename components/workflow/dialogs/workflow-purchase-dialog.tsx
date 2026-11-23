"use client"

import { Sparkles, X } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { PricingSection } from '@/components/pricing-section'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { useWorkflow } from '../workflow-context'

/**
 * 积分 / 订阅不足弹窗。
 *
 * 两种形态：
 * - 默认：提示文案 + 「升级」按钮（跳转到订阅弹窗）
 * - showPricingInline：内嵌展示定价面板
 */
export function WorkflowPurchaseDialog() {
  const t = useTranslations('operate')
  const { state, actions, setters } = useWorkflow()
  const { showPurchaseDialog, showPricingInline, purchaseDialogType, currentPoints } = state

  return (
    <Dialog open={showPurchaseDialog} onOpenChange={setters.setShowPurchaseDialog}>
      {!showPricingInline ? (
        <DialogContent className="sm:max-w-lg p-0 overflow-hidden">
          <div className="p-6 pb-4">
            <DialogHeader className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-primary" />
                </div>
                <div>
                  <DialogTitle className="text-lg font-semibold">
                    {purchaseDialogType === 'points' ? t('pointsInsufficient') : t('upgradeTitle')}
                  </DialogTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    {purchaseDialogType === 'points'
                      ? t('pointsInsufficientDesc', { points: currentPoints || 0 })
                      : t('subscriptionDialogMessage')}
                  </p>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="px-6 pb-6">
            <div className="space-y-4">
              <div className="flex items-center justify-end gap-3 pt-2">
                <Button
                  autoFocus
                  onClick={() => {
                    // 关闭当前提示弹窗，触发订阅弹窗
                    setters.setShowPurchaseDialog(false)
                    actions.openUpgradeDialog()
                  }}
                  className="px-6 flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  {t('upgrade')}
                </Button>
                <Button variant="ghost" onClick={() => setters.setShowPurchaseDialog(false)} className="px-4">
                  {t('cancel')}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      ) : (
        <DialogContent className="max-w-5xl p-0 overflow-hidden">
          <div className="p-4 flex items-center justify-between">
            <DialogTitle className="text-lg font-semibold">{t('upgradeTitle')}</DialogTitle>
            <Button
              variant="ghost"
              onClick={() => {
                setters.setShowPricingInline(false)
                setters.setShowPurchaseDialog(false)
              }}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
          <div className="p-4">
            <PricingSection />
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
