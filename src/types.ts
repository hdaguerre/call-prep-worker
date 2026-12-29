export const MODALITIES = ["image_generation", "image_editing", "video", "audio", "llm", "3d", "media_processing", "moderation"] as const;
export type Modality = (typeof MODALITIES)[number];

export const VOLUME_KINDS = ["public_api", "developers", "usage_pricing", "scale_claim", "enterprise"] as const;
export type VolumeKind = (typeof VOLUME_KINDS)[number];

export type Quoted = { quote: string };
export type Facts = {
  what_they_ship: (Quoted & { claim: string })[];
  core_gen_media: (Quoted & { is_core: boolean })[];
  modalities: (Quoted & { modality: Modality })[];
  volume: (Quoted & { kind: VolumeKind })[];
  sells_inference: (Quoted & { is_seller: boolean })[];
  own_models: (Quoted & { trains_own: boolean })[];
};
