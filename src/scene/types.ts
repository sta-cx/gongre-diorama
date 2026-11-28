export const COLLECTION_SCENE_PATH = '/collection-scene'
export const SCENE_SPEEDS = [0.5, 1, 2] as const
export type SceneSpeed = (typeof SCENE_SPEEDS)[number]
