import type { WorkflowCharacter, WorkflowScene, WorkflowStep, WorkflowStoryboard } from './workflow-types'

/** Older projects can store a compact list of completed scenes, or a positional list. */
export function alignRestoredScenes<T extends { sceneIndex?: number; sceneId?: string | number }>(
  scenes: { id: string | number }[],
  items: T[],
): T[] {
  const aligned: T[] = []
  items.forEach((item, position) => {
    if (!item) return
    const byId = item.sceneId == null ? -1 : scenes.findIndex(scene => String(scene.id) === String(item.sceneId))
    const index = byId >= 0 ? byId : item.sceneIndex ?? position
    if (Number.isInteger(index) && index >= 0 && index < scenes.length) aligned[index] = item
  })
  return aligned
}

type SavedBoard = WorkflowStoryboard & { imageUrl?: string }
type FramePrompts = Pick<WorkflowScene, 'firstFramePrompt' | 'lastFramePrompt'>

export function isStoryboardComplete(board: SavedBoard | undefined, scene: FramePrompts, mode?: string) {
  if (mode === 'first-last-frame' && (scene.firstFramePrompt && scene.lastFramePrompt || board?.firstFrameUrl || board?.lastFrameUrl)) {
    return Boolean(board?.firstFrameUrl && board?.lastFrameUrl)
  }
  return Boolean(board?.url || board?.imageUrl)
}

export function getResumeStep(
  script: { characters?: WorkflowCharacter[]; scenes: FramePrompts[] },
  characters: WorkflowCharacter[],
  storyboards: SavedBoard[],
  videos: { videoUrl?: string }[],
  finalUrl?: string,
  mode?: string,
): Exclude<WorkflowStep, 'script'> {
  const completed = new Set(characters.filter(c => c?.imageUrl).map(c => String(c.id)))
  if (script.characters?.some(c => c && !completed.has(String(c.id)))) return 'character'
  if (script.scenes.some((scene, i) => !isStoryboardComplete(storyboards[i], scene, mode))) return 'storyboard'
  if (script.scenes.some((_, i) => !videos[i]?.videoUrl)) return 'scenes'
  return finalUrl ? 'idle' : 'video'
}
