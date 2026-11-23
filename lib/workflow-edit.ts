/** A local edit replaces one input and invalidates its dependent assets in the new version. */
export interface WorkflowEdit {
  kind: 'character' | 'storyboard' | 'scene_video'
  itemId: string | number
  frame?: 'first' | 'last'
  prompt?: string
  imageUrl?: string
}

export function sceneUsesCharacter(scene: any, character: any): boolean {
  if (Array.isArray(scene.characterIds) && scene.characterIds.length) {
    return scene.characterIds.some((id: unknown) => String(id) === String(character.id))
  }
  const name = typeof character.name === 'string' ? character.name.trim().toLowerCase() : ''
  return !!name && (
    (Array.isArray(scene.visualElements) && scene.visualElements.some((item: any) =>
      item?.type === 'character' && typeof item.name === 'string' && item.name.toLowerCase() === name)) ||
    [scene.plot, scene.description, scene.narration].some(text => typeof text === 'string' && text.toLowerCase().includes(name))
  )
}

interface VersionAssets {
  scriptScenes: unknown
  characterData: unknown
  storyboardData: unknown
  sceneVideoData: unknown
}

/** Some early versions stored the JSON array as a JSON string. */
function readItems(value: unknown): any[] {
  const items = typeof value === 'string' ? JSON.parse(value) : value
  if (items == null) return []
  if (!Array.isArray(items)) throw new Error('Invalid saved asset list')
  return items
}

export function prepareWorkflowEdit(source: VersionAssets, edit: WorkflowEdit) {
  const scenes = readItems(source.scriptScenes)
  const characters = readItems(source.characterData)
  const boards = readItems(source.storyboardData)
  const videos = readItems(source.sceneVideoData)
  const matches = (id: unknown) => String(id) === String(edit.itemId)
  const character = edit.kind === 'character' ? characters.find(c => c && matches(c.id)) : null
  const index = scenes.findIndex(scene => scene && matches(scene.id))
  if (edit.kind === 'character' ? !character : index < 0) return null

  const affected = new Set<number>()
  scenes.forEach((scene, i) => {
    if (edit.kind === 'character' ? sceneUsesCharacter(scene, character) : i === index) affected.add(i)
  })
  const imageUrl = edit.kind === 'storyboard' ? edit.imageUrl || '' : ''
  const promptKey = edit.kind === 'scene_video' ? 'sceneVideoPrompt'
    : edit.frame ? `${edit.frame}FramePrompt` : 'storyboardPrompt'
  const scriptScenes = scenes.map((scene, i) => i === index && edit.kind !== 'character' && edit.prompt
    ? { ...scene, [promptKey]: edit.prompt } : scene)
  const characterData = characters.map(c => c && edit.kind === 'character' && matches(c.id) ? {
    ...c, imageUrl: edit.imageUrl || '', thumbnailUrl: edit.imageUrl || '', generationError: null,
    ...(edit.prompt ? { prompt: edit.prompt, generationPrompt: edit.prompt } : {}),
  } : c)

  const sceneIndexFor = (item: any, position: number) => {
    if (Number.isInteger(item.baseSceneIndex) && item.baseSceneIndex >= 0) return item.baseSceneIndex
    const id = String(item.sceneId ?? item.id ?? '').replace(/_(first|last)$/, '')
    const byId = scenes.findIndex(scene => String(scene.id) === id)
    return byId >= 0 ? byId : item.sceneIndex ?? position
  }

  // Keep placeholders and both split-row and legacy single-row frame layouts.
  const storyboardData = boards.map((board, pos) => {
    if (!board || edit.kind === 'scene_video' || !affected.has(sceneIndexFor(board, pos))) return board
    const role = board.frameType || String(board.id).match(/_(first|last)$/)?.[1]
    if (edit.frame && role && edit.frame !== role) return board
    if (edit.frame && !role) {
      const change = { ...board, [`${edit.frame}FrameUrl`]: imageUrl }
      if (edit.frame === 'first') Object.assign(change, { imageUrl, url: imageUrl })
      if (edit.prompt) change[promptKey] = edit.prompt
      return change
    }
    const patch = {
      ...board, imageUrl, url: imageUrl, thumbnailUrl: imageUrl, generationError: null,
      ...(edit.kind === 'storyboard' && edit.prompt ? { prompt: edit.prompt, [promptKey]: edit.prompt } : {}),
    }
    if (!role) {
      patch.firstFrameUrl = imageUrl
      patch.lastFrameUrl = ''
    }
    return patch
  })
  // Legacy compact lists and current positional arrays are both written in script order.
  const sceneVideoData = scenes.map((scene, sceneIndex) => ({ sceneId: scene.id, sceneIndex, videoUrl: '', prompt: scene.sceneVideoPrompt || '' }))
  videos.forEach((video, pos) => {
    if (!video) return
    const i = sceneIndexFor(video, pos)
    if (i >= 0 && i < scenes.length) sceneVideoData[i] = video
  })
  for (const i of affected) {
    const scene = scriptScenes[i]
    sceneVideoData[i] = { sceneId: scene.id, sceneIndex: i, videoUrl: '', prompt: scene.sceneVideoPrompt || '' }
    if (edit.kind !== 'scene_video' && !storyboardData.some((b, pos) => b && sceneIndexFor(b, pos) === i && !b.frameType && !String(b.id).match(/_(first|last)$/))) {
      storyboardData.push({ id: scene.id, sceneId: scene.id, imageUrl: edit.frame === 'last' ? '' : imageUrl, ...(edit.frame ? { [`${edit.frame}FrameUrl`]: imageUrl } : {}) })
    }
  }
  return { scriptScenes, characterData, storyboardData, sceneVideoData, affectedScenes: [...affected] }
}
