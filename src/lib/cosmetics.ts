import type { CSSProperties } from 'react';
import type { AvatarBorderId, ShopColorId, UsernameFontId } from '../types';

export const SHOP_ITEM_PRICE = 300;
export const STARS_PER_MINUTE = 1;
export const HEART_STAR_BONUS_PER_HEART = 0.0005; // +0.05% per heart earned

export function getStarEarnRate(totalHearts: number): number {
  const safeHearts = Math.max(0, Number.isFinite(totalHearts) ? totalHearts : 0);
  return STARS_PER_MINUTE * (1 + safeHearts * HEART_STAR_BONUS_PER_HEART);
}

export interface FontShopOption {
  id: Exclude<UsernameFontId, 'default'>;
  itemKey: string;
  label: string;
  description: string;
  fontFamily: string;
  price: number;
}

export interface ColorShopOption {
  id: Exclude<ShopColorId, 'default'>;
  itemKey: string;
  label: string;
  hex: string;
  price: number;
}

export interface BorderShopOption {
  id: Exclude<AvatarBorderId, 'default'>;
  itemKey: string;
  label: string;
  description: string;
  price: number;
}

export const FONT_SHOP_OPTIONS: FontShopOption[] = [
  {
    id: 'sans',
    itemKey: 'font:sans',
    label: 'Sans',
    description: 'Undertale Comic Sans style',
    fontFamily: "'Comic Sans MS', 'Comic Sans', 'Comic Neue', cursive, sans-serif",
    price: SHOP_ITEM_PRICE,
  },
  {
    id: 'rubik',
    itemKey: 'font:rubik',
    label: 'Rubik',
    description: 'Rounded friendly studio type',
    fontFamily: "'Rubik', sans-serif",
    price: SHOP_ITEM_PRICE,
  },
  {
    id: 'minecraft',
    itemKey: 'font:minecraft',
    label: 'Minecraft',
    description: 'Minecraft in-game chat font',
    fontFamily: "'Minecraft', 'Minecraftia', 'Mojangles', 'Pixelify Sans', monospace",
    price: SHOP_ITEM_PRICE,
  },
  {
    id: 'papyrus',
    itemKey: 'font:papyrus',
    label: 'Papyrus',
    description: 'Undertale Papyrus style',
    fontFamily: "'Papyrus', 'Fondamento', fantasy, serif",
    price: SHOP_ITEM_PRICE,
  },
];

export const COLOR_SHOP_OPTIONS: ColorShopOption[] = [
  { id: 'blue', itemKey: 'color:blue', label: 'Blue', hex: '#3B82F6', price: SHOP_ITEM_PRICE },
  { id: 'pink', itemKey: 'color:pink', label: 'Pink', hex: '#EC4899', price: SHOP_ITEM_PRICE },
  { id: 'indigo', itemKey: 'color:indigo', label: 'Indigo', hex: '#7B5CE6', price: SHOP_ITEM_PRICE },
  { id: 'blurple', itemKey: 'color:blurple', label: 'Blurple', hex: '#5865F2', price: SHOP_ITEM_PRICE },
  { id: 'teal', itemKey: 'color:teal', label: 'Teal', hex: '#14B8A6', price: SHOP_ITEM_PRICE },
  { id: 'red', itemKey: 'color:red', label: 'Red', hex: '#EF4444', price: SHOP_ITEM_PRICE },
  {
    id: 'light-yellow',
    itemKey: 'color:light-yellow',
    label: 'Light Yellow',
    hex: '#FEF08A',
    price: SHOP_ITEM_PRICE,
  },
];

export const BORDER_SHOP_OPTIONS: BorderShopOption[] = [
  {
    id: 'dotted',
    itemKey: 'border:dotted',
    label: 'Dotted border',
    description: 'Clean orbit of crisp circular dots',
    price: SHOP_ITEM_PRICE,
  },
  {
    id: 'dotted-line',
    itemKey: 'border:dotted-line',
    label: 'Dotted line border',
    description: 'Segmented dashed ring around your avatar',
    price: SHOP_ITEM_PRICE,
  },
  {
    id: 'twinkle-star',
    itemKey: 'border:twinkle-star',
    label: 'Twinkle Star pattern border',
    description: 'Shimmering golden stars around your profile',
    price: SHOP_ITEM_PRICE,
  },
];

export const ALL_SHOP_ITEM_KEYS = new Set<string>([
  ...FONT_SHOP_OPTIONS.map((f) => f.itemKey),
  ...COLOR_SHOP_OPTIONS.map((c) => c.itemKey),
  ...BORDER_SHOP_OPTIONS.map((b) => b.itemKey),
]);

export function getUsernameFontStyle(fontId?: UsernameFontId): CSSProperties | undefined {
  if (!fontId || fontId === 'default') return undefined;
  const found = FONT_SHOP_OPTIONS.find((f) => f.id === fontId);
  if (!found) return undefined;
  return { fontFamily: found.fontFamily };
}

export function getShopColorHex(colorId?: ShopColorId): string | undefined {
  if (!colorId || colorId === 'default') return undefined;
  return COLOR_SHOP_OPTIONS.find((c) => c.id === colorId)?.hex;
}

export function getUsernameStyle(
  fontId?: UsernameFontId,
  colorId?: ShopColorId,
): CSSProperties | undefined {
  const fontStyle = getUsernameFontStyle(fontId);
  const colorHex = getShopColorHex(colorId);
  if (!fontStyle && !colorHex) return undefined;
  return {
    ...fontStyle,
    ...(colorHex ? { color: colorHex } : {}),
  };
}
