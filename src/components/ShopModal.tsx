import { useRef, useState } from 'react';
import { Check, CircleDot, Palette, Sparkles, Star, Type, X } from 'lucide-react';
import type {
  AvatarBorderId,
  ShopCategory,
  ShopColorId,
  UserProfile,
  UsernameFontId,
} from '../types';
import {
  BORDER_SHOP_OPTIONS,
  COLOR_SHOP_OPTIONS,
  FONT_SHOP_OPTIONS,
  SHOP_ITEM_PRICE,
  getShopColorHex,
  getStarEarnRate,
  getUsernameStyle,
} from '../lib/cosmetics';
import { AvatarWithBorder } from './AvatarWithBorder';

interface ShopModalProps {
  open: boolean;
  stars: number;
  totalHearts: number;
  starProgressSeconds: number;
  unlockedItems: string[];
  profile: UserProfile;
  onClose: () => void;
  onPurchaseItem: (itemKey: string, price: number) => boolean;
  onEquipFont: (fontId: UsernameFontId) => void;
  onEquipUsernameColor: (colorId: ShopColorId) => void;
  onEquipPlaybackBarColor: (colorId: ShopColorId) => void;
  onEquipBorder: (borderId: AvatarBorderId) => void;
  onEquipBorderColor: (colorId: ShopColorId) => void;
}

const SHOP_TABS: { id: ShopCategory; label: string; icon: typeof Type }[] = [
  { id: 'fonts', label: 'Fonts', icon: Type },
  { id: 'colors', label: 'Colors', icon: Palette },
  { id: 'borders', label: 'Borders', icon: CircleDot },
];

export function ShopModal({
  open,
  stars,
  totalHearts,
  starProgressSeconds,
  unlockedItems,
  profile,
  onClose,
  onPurchaseItem,
  onEquipFont,
  onEquipUsernameColor,
  onEquipPlaybackBarColor,
  onEquipBorder,
  onEquipBorderColor,
}: ShopModalProps) {
  const [category, setCategory] = useState<ShopCategory>('fonts');
  const [shakingItem, setShakingItem] = useState<{ key: string; nonce: number } | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  if (!open) return null;

  const unlockedSet = new Set(unlockedItems);
  const earnRate = getStarEarnRate(totalHearts);
  const heartBonusPct = totalHearts > 0 ? Number((totalHearts * 0.05).toFixed(2)) : 0;
  const secondsToNext = Math.max(1, Math.ceil((60 - (starProgressSeconds % 60)) / Math.max(1, earnRate)));
  const previewBarHex = getShopColorHex(profile.playbackBarColor) ?? '#F4F3EF';

  const triggerCantAfford = (itemKey: string) => {
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    setShakingItem((prev) => ({ key: itemKey, nonce: (prev?.nonce ?? 0) + 1 }));
    shakeTimerRef.current = window.setTimeout(() => {
      setShakingItem(null);
      shakeTimerRef.current = null;
    }, 450);
  };

  const handleBuy = (itemKey: string, onOwned?: () => void) => {
    if (stars < SHOP_ITEM_PRICE) {
      triggerCantAfford(itemKey);
      return;
    }
    const ok = onPurchaseItem(itemKey, SHOP_ITEM_PRICE);
    if (ok) {
      onOwned?.();
    } else {
      triggerCantAfford(itemKey);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm overscroll-none sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-modal-title"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-3xl border border-white/[0.1] bg-[#16181D] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl overscroll-contain sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — closed strictly via the X button */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="min-w-0">
            <h2 id="shop-modal-title" className="text-lg font-semibold text-[#F4F3EF]">
              Shop
            </h2>
            <p className="mt-0.5 text-xs text-[#A1A5B0]">
              +1 star/min{heartBonusPct > 0 ? ` (+${heartBonusPct}% heart bonus)` : ''} · {secondsToNext}s to next reward
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <div className="font-mono-tabular flex items-center gap-1.5 text-sm font-semibold text-[#F4F3EF]">
              <Star size={16} className="text-[#FACC15]" fill="#FACC15" />
              <span>{stars}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close shop"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#A1A5B0] transition-colors hover:bg-white/[0.06] hover:text-[#F4F3EF]"
            >
              <X size={19} />
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="mt-4 grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-white/[0.06] bg-[#111318] p-1">
          {SHOP_TABS.map((tab) => {
            const active = category === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[36px] ${
                  active
                    ? 'bg-[#262A33] text-[#F4F3EF]'
                    : 'text-[#A1A5B0] hover:text-[#F4F3EF]'
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Catalog */}
        <div className="mt-4 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-0.5">
          {category === 'fonts' && (
            <>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0E0F12]/70 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-[#6F7480]">Username preview</p>
                  <p
                    className="mt-0.5 truncate text-base font-semibold text-[#F4F3EF]"
                    style={getUsernameStyle(profile.usernameFont, profile.usernameColor)}
                  >
                    {profile.username}
                  </p>
                </div>
                {profile.usernameFont !== 'default' && (
                  <button
                    type="button"
                    onClick={() => onEquipFont('default')}
                    className="shrink-0 text-xs font-medium text-[#A1A5B0] underline-offset-2 hover:text-[#F4F3EF] hover:underline"
                  >
                    Reset font
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {FONT_SHOP_OPTIONS.map((font) => {
                  const owned = unlockedSet.has(font.itemKey);
                  const equipped = profile.usernameFont === font.id;
                  const canAfford = stars >= font.price;
                  const isShaking = shakingItem?.key === font.itemKey;
                  return (
                    <div
                      key={font.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                        equipped
                          ? 'border-[#E8553A]/50 bg-[#1C1F26]'
                          : 'border-white/[0.07] bg-[#121419]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-base font-semibold text-[#F4F3EF]"
                          style={{ fontFamily: font.fontFamily }}
                        >
                          {profile.username}
                        </p>
                        <p className="mt-0.5 text-xs text-[#A1A5B0]">
                          {font.label} · {font.description}
                        </p>
                      </div>

                      {owned ? (
                        <button
                          type="button"
                          onClick={() => onEquipFont(equipped ? 'default' : font.id)}
                          className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            equipped
                              ? 'bg-[#E8553A] text-[#F4F3EF]'
                              : 'border border-white/[0.12] bg-[#1E2128] text-[#F4F3EF] hover:bg-[#272B34]'
                          }`}
                        >
                          {equipped && <Check size={13} />}
                          <span>{equipped ? 'Equipped' : 'Equip'}</span>
                        </button>
                      ) : (
                        <button
                          key={isShaking ? `${font.itemKey}-${shakingItem.nonce}` : font.itemKey}
                          type="button"
                          onClick={() => handleBuy(font.itemKey, () => onEquipFont(font.id))}
                          className={`font-mono-tabular inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            isShaking
                              ? 'animate-shop-cant-afford border border-[#EF4444] bg-[#EF4444] text-[#F4F3EF]'
                              : canAfford
                                ? 'bg-[#FACC15] text-[#0E0F12] hover:bg-[#fde047]'
                                : 'border border-white/[0.1] bg-[#1E2128] text-[#8C919E]'
                          }`}
                        >
                          <Star size={13} fill="currentColor" />
                          <span>{font.price}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {category === 'colors' && (
            <>
              <div className="space-y-3 rounded-xl border border-white/[0.07] bg-[#0E0F12]/70 px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <AvatarWithBorder
                      avatarDataUrl={profile.avatarDataUrl}
                      username={profile.username}
                      borderId={profile.avatarBorder}
                      borderColor={profile.avatarBorderColor}
                      size="xs"
                    />
                    <span
                      className="truncate text-sm font-semibold text-[#F4F3EF]"
                      style={getUsernameStyle(profile.usernameFont, profile.usernameColor)}
                    >
                      {profile.username}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2.5 text-[11px]">
                    {profile.usernameColor !== 'default' && (
                      <button
                        type="button"
                        onClick={() => onEquipUsernameColor('default')}
                        className="text-[#A1A5B0] hover:text-[#F4F3EF] hover:underline"
                      >
                        Reset name
                      </button>
                    )}
                    {profile.playbackBarColor !== 'default' && (
                      <button
                        type="button"
                        onClick={() => onEquipPlaybackBarColor('default')}
                        className="text-[#A1A5B0] hover:text-[#F4F3EF] hover:underline"
                      >
                        Reset bar
                      </button>
                    )}
                    {profile.avatarBorderColor !== 'default' && (
                      <button
                        type="button"
                        onClick={() => onEquipBorderColor('default')}
                        className="text-[#A1A5B0] hover:text-[#F4F3EF] hover:underline"
                      >
                        Reset border
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                    <div
                      className="h-full w-3/5 rounded-full transition-colors"
                      style={{ backgroundColor: previewBarHex }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[#6F7480]">
                    Apply purchased colors to your username, playback bar, or avatar border
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {COLOR_SHOP_OPTIONS.map((color) => {
                  const owned = unlockedSet.has(color.itemKey);
                  const activeName = profile.usernameColor === color.id;
                  const activeBar = profile.playbackBarColor === color.id;
                  const activeBorder = profile.avatarBorderColor === color.id;
                  const canAfford = stars >= color.price;
                  const isShaking = shakingItem?.key === color.itemKey;

                  return (
                    <div
                      key={color.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                        activeName || activeBar || activeBorder
                          ? 'border-white/[0.2] bg-[#1C1F26]'
                          : 'border-white/[0.07] bg-[#121419]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="h-7 w-7 shrink-0 rounded-full border border-white/[0.2]"
                          style={{ backgroundColor: color.hex }}
                          aria-hidden="true"
                        />
                        <p className="truncate text-sm font-semibold text-[#F4F3EF]">
                          {color.label}
                        </p>
                      </div>

                      {owned ? (
                        <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onEquipUsernameColor(activeName ? 'default' : color.id)
                            }
                            className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              activeName
                                ? 'bg-[#E8553A] text-[#F4F3EF]'
                                : 'border border-white/[0.12] bg-[#1E2128] text-[#C8CBD3] hover:text-[#F4F3EF]'
                            }`}
                          >
                            {activeName && <Check size={12} />}
                            <span>Username</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onEquipPlaybackBarColor(activeBar ? 'default' : color.id)
                            }
                            className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              activeBar
                                ? 'bg-[#E8553A] text-[#F4F3EF]'
                                : 'border border-white/[0.12] bg-[#1E2128] text-[#C8CBD3] hover:text-[#F4F3EF]'
                            }`}
                          >
                            {activeBar && <Check size={12} />}
                            <span>Play Bar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onEquipBorderColor(activeBorder ? 'default' : color.id)
                            }
                            className={`inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              activeBorder
                                ? 'bg-[#E8553A] text-[#F4F3EF]'
                                : 'border border-white/[0.12] bg-[#1E2128] text-[#C8CBD3] hover:text-[#F4F3EF]'
                            }`}
                          >
                            {activeBorder && <Check size={12} />}
                            <span>Border</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          key={isShaking ? `${color.itemKey}-${shakingItem.nonce}` : color.itemKey}
                          type="button"
                          onClick={() => handleBuy(color.itemKey)}
                          className={`font-mono-tabular inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            isShaking
                              ? 'animate-shop-cant-afford border border-[#EF4444] bg-[#EF4444] text-[#F4F3EF]'
                              : canAfford
                                ? 'bg-[#FACC15] text-[#0E0F12] hover:bg-[#fde047]'
                                : 'border border-white/[0.1] bg-[#1E2128] text-[#8C919E]'
                          }`}
                        >
                          <Star size={13} fill="currentColor" />
                          <span>{color.price}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {category === 'borders' && (
            <>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0E0F12]/70 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <AvatarWithBorder
                    avatarDataUrl={profile.avatarDataUrl}
                    username={profile.username}
                    borderId={profile.avatarBorder}
                    borderColor={profile.avatarBorderColor}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] text-[#6F7480]">Profile border preview</p>
                    <p className="truncate text-sm font-medium text-[#F4F3EF]">
                      {profile.avatarBorder === 'default'
                        ? 'Default ring'
                        : BORDER_SHOP_OPTIONS.find((b) => b.id === profile.avatarBorder)?.label}
                    </p>
                  </div>
                </div>
                {profile.avatarBorder !== 'default' && (
                  <button
                    type="button"
                    onClick={() => onEquipBorder('default')}
                    className="shrink-0 text-xs font-medium text-[#A1A5B0] hover:text-[#F4F3EF] hover:underline"
                  >
                    Reset border
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {BORDER_SHOP_OPTIONS.map((border) => {
                  const owned = unlockedSet.has(border.itemKey);
                  const equipped = profile.avatarBorder === border.id;
                  const canAfford = stars >= border.price;
                  const isShaking = shakingItem?.key === border.itemKey;

                  return (
                    <div
                      key={border.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                        equipped
                          ? 'border-[#E8553A]/50 bg-[#1C1F26]'
                          : 'border-white/[0.07] bg-[#121419]'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <AvatarWithBorder
                          avatarDataUrl={profile.avatarDataUrl}
                          username={profile.username}
                          borderId={border.id}
                          borderColor={profile.avatarBorderColor}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#F4F3EF]">
                            {border.label}
                          </p>
                          <p className="mt-0.5 text-xs text-[#A1A5B0]">{border.description}</p>
                        </div>
                      </div>

                      {owned ? (
                        <button
                          type="button"
                          onClick={() => onEquipBorder(equipped ? 'default' : border.id)}
                          className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            equipped
                              ? 'bg-[#E8553A] text-[#F4F3EF]'
                              : 'border border-white/[0.12] bg-[#1E2128] text-[#F4F3EF] hover:bg-[#272B34]'
                          }`}
                        >
                          {equipped ? <Check size={13} /> : <Sparkles size={13} />}
                          <span>{equipped ? 'Equipped' : 'Equip'}</span>
                        </button>
                      ) : (
                        <button
                          key={isShaking ? `${border.itemKey}-${shakingItem.nonce}` : border.itemKey}
                          type="button"
                          onClick={() => handleBuy(border.itemKey, () => onEquipBorder(border.id))}
                          className={`font-mono-tabular inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            isShaking
                              ? 'animate-shop-cant-afford border border-[#EF4444] bg-[#EF4444] text-[#F4F3EF]'
                              : canAfford
                                ? 'bg-[#FACC15] text-[#0E0F12] hover:bg-[#fde047]'
                                : 'border border-white/[0.1] bg-[#1E2128] text-[#8C919E]'
                          }`}
                        >
                          <Star size={13} fill="currentColor" />
                          <span>{border.price}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
