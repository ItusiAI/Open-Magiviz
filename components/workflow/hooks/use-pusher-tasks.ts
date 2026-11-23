"use client"

import { useCallback, useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'

import { disconnectPusher, subscribeToTask } from '@/lib/pusher-client'

/** 生成任务类型 */
export type WorkflowTaskType = 'character' | 'storyboard' | 'video' | 'compose'

/** 等待生成结果的入参 */
export interface WaitForGenerationResultParams {
  taskId: string
  type: WorkflowTaskType
  timeoutMs?: number
}

/**
 * Pusher 实时任务订阅 hook。
 *
 * 负责：订阅 Kie.ai 任务频道、等待成功/失败推送、超时处理、组件卸载时清理。
 */
export function usePusherTasks() {
  const t = useTranslations('operate')

  const pendingTasksRef = useRef(new Map<string, {
    resolve: (data: any) => void
    cleanup: () => void
    result: Promise<any>
  }>())

  /** 组件是否已挂载 */
  const isMountedRef = useRef(false)
  /** 所有活跃的 waitForWorkflowResume 定时器 */
  const resumeCheckTimersRef = useRef<Set<NodeJS.Timeout>>(new Set())

  useEffect(() => {
    isMountedRef.current = true

    return () => {
      isMountedRef.current = false
      // 清理所有活跃的等待恢复检查定时器
      resumeCheckTimersRef.current.forEach((timer) => {
        clearTimeout(timer)
      })
      resumeCheckTimersRef.current.clear()
      pendingTasksRef.current.forEach(task => task.cleanup())
      disconnectPusher()
      pendingTasksRef.current.clear()
    }
  }, [])

  /**
   * 使用 Pusher 实时等待生成结果。
   *
   * @param taskId - Kie.ai 返回的任务 ID
   * @param type - 生成类型
   * @param timeoutMs - 超时时间（默认 480000ms = 8 分钟）
   */
  const waitForGenerationResult = useCallback(
    async (params: WaitForGenerationResultParams): Promise<any> => {
      const { taskId, type, timeoutMs = 480000 } = params

      const tasks = pendingTasksRef.current
      const existing = tasks.get(taskId)
      if (existing) return existing.result

      let unsubscribe: (() => void) | undefined
      let timeout: ReturnType<typeof setTimeout>
      const cleanup = () => {
        clearTimeout(timeout)
        tasks.delete(taskId)
        unsubscribe?.()
      }
      let complete!: (data: any) => void
      const result = new Promise((resolve, reject) => {
        complete = (data) => {
          cleanup()
          resolve(data)
        }
        timeout = setTimeout(() => {
          cleanup()
          reject(new Error(t('waitingGenerationResultTimeout', { seconds: timeoutMs / 1000 })))
        }, timeoutMs)
      })
      tasks.set(taskId, { resolve: complete, cleanup, result })
      unsubscribe = subscribeToTask({
        taskId,
        onSuccess: data => tasks.get(taskId)?.resolve(data),
        onFail: data => tasks.get(taskId)?.resolve({
          error: data?.error || t('generationFailed'),
          imageUrl: '', videoUrl: '', resultUrls: [],
        }),
        onError: error => console.error('[Pusher] 订阅错误:', { taskId, type, error }),
      })
      if (!tasks.has(taskId)) unsubscribe()
      return result
    },
    [t]
  )

  return {
    waitForGenerationResult,
    isMountedRef,
    resumeCheckTimersRef,
    pendingTasksRef,
  }
}
