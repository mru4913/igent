export type AssetType = 'image' | 'video' | 'audio' | 'document' | 'other';

export interface Asset {
  id: string;
  name: string;
  path: string;
  type: AssetType;
  size: number;
  createdAt: number;
}
