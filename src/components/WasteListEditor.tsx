import React from 'react';
import { CheckCircle2, Minus, Plus, PlusCircle, Trash2 } from 'lucide-react';
import { CV_CLASS_KEYS } from '../constants/mountains';
import { useI18n } from '../i18n/I18nContext';
import type {
  CheckinItem,
  DescentWasteItem,
  ExpectedWasteItem,
  PhotoStage,
  WasteClassId,
} from '../types/huluguard';

interface WasteListEditorProps {
  stage: PhotoStage;
  items: (CheckinItem | DescentWasteItem)[];
  expectedWaste?: ExpectedWasteItem[];
  confirmedNotice: boolean;
  isSaving?: boolean;
  onAddManualItem: () => void;
  onAdjustQuantity: (itemId: string, delta: number) => void;
  onChangeClass: (itemId: string, nextClass: WasteClassId) => void;
  onToggleReusable?: (itemId: string) => void;
  onRemoveItem: (itemId: string) => void;
  onConfirmList: () => Promise<void>;
}

export const WasteListEditor: React.FC<WasteListEditorProps> = ({
  stage,
  items,
  expectedWaste = [],
  confirmedNotice,
  isSaving = false,
  onAddManualItem,
  onAdjustQuantity,
  onChangeClass,
  onToggleReusable,
  onRemoveItem,
  onConfirmList,
}) => {
  const { t } = useI18n();
  const isLogistics = stage === 'LOGISTICS';

  const confirmBtnLabel = isSaving
    ? t('cv.savingConfirmBtn')
    : confirmedNotice
    ? isLogistics
      ? t('cv.logisticsConfirmedBtn')
      : t('cv.descentConfirmedBtn')
    : isLogistics
    ? t('cv.confirmLogisticsBtn')
    : t('cv.confirmDescentBtn');

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#263F35]/15 bg-[#F7F5ED] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[#263F35]">
            {isLogistics ? t('cv.logisticsListTitle') : t('cv.descentListTitle')}
          </h3>
          <button
            type="button"
            onClick={onAddManualItem}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/60 px-3.5 py-1.5 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD]"
          >
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('cv.addItemManualBtn')}</span>
          </button>
        </div>

        {items.length === 0 ? (
          <p className="rounded-xl border border-[#263F35]/10 bg-[#EAE9DD]/35 p-4 text-sm text-[#3E5246]">
            {t('cv.emptyItemsNotice')}
          </p>
        ) : (
          <ul
            className="space-y-3"
            data-testid={isLogistics ? 'logistics-items-list' : 'descent-items-list'}
          >
            {items.map((item) => {
              const classLabel = t(`wasteClasses.${item.class_name}`);
              const isReusable = 'is_reusable' in item ? item.is_reusable : false;

              return (
                <li
                  key={item.id}
                  className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/40 p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <label className="sr-only" htmlFor={`class-select-${item.id}`}>
                        {t('cv.classColumnLabel')}
                      </label>
                      <select
                        id={`class-select-${item.id}`}
                        value={item.class_name}
                        onChange={(e) =>
                          onChangeClass(item.id, e.target.value as WasteClassId)
                        }
                        className="w-full sm:max-w-xs min-h-[42px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-1.5 text-sm font-medium text-[#263F35] focus:border-[#263F35] focus:outline-none"
                      >
                        {CV_CLASS_KEYS.map((clsKey) => (
                          <option key={clsKey} value={clsKey}>
                            {t(`wasteClasses.${clsKey}`)}
                          </option>
                        ))}
                      </select>

                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#607565]">
                        <span>
                          {t('cv.aiDetectedTag', { count: item.ai_detected_quantity })}
                        </span>
                        {item.manual_correction && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#8C623D]">
                              {t('cv.manualCorrectionTag')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Quantity Stepper + Remove */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-label={t('cv.decreaseQtyAria', { name: classLabel })}
                        onClick={() => onAdjustQuantity(item.id, -1)}
                        className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]"
                      >
                        <Minus className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <span className="w-8 text-center text-base font-semibold tabular-nums text-[#263F35]">
                        {item.quantity}
                      </span>

                      <button
                        type="button"
                        aria-label={t('cv.increaseQtyAria', { name: classLabel })}
                        onClick={() => onAdjustQuantity(item.id, 1)}
                        className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        aria-label={`${t('cv.removeItemBtn')}: ${classLabel}`}
                        onClick={() => onRemoveItem(item.id)}
                        className="ml-1 flex h-11 w-11 items-center justify-center rounded-lg text-[#607565] hover:bg-[#F4E6E2] hover:text-[#8C3B2B]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Reusable Toggle (Logistics Check-in Only) */}
                  {isLogistics && onToggleReusable && (
                    <div className="border-t border-[#263F35]/10 pt-1">
                      <label
                        htmlFor={`reusable-${item.id}`}
                        className="inline-flex min-h-[44px] items-center gap-2.5 text-xs font-medium text-[#3E5246] cursor-pointer"
                      >
                        <input
                          id={`reusable-${item.id}`}
                          type="checkbox"
                          checked={isReusable}
                          onChange={() => onToggleReusable(item.id)}
                          className="h-4 w-4 accent-[#263F35]"
                        />
                        <span>{t('cv.reusableToggleLabel')}</span>
                      </label>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {confirmedNotice && (
          <div
            data-testid={isLogistics ? 'logistics-confirmed-banner' : 'descent-confirmed-banner'}
            className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 p-4 flex items-start gap-3"
          >
            <CheckCircle2 className="h-5 w-5 text-[#263F35] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5 text-xs">
              <p className="text-sm font-semibold text-[#263F35]">
                {isLogistics ? t('cv.logisticsConfirmedTitle') : t('cv.descentConfirmedTitle')}
              </p>
              <p className="text-[#3E5246]">
                {isLogistics ? t('cv.logisticsConfirmedSubtitle') : t('cv.descentConfirmedSubtitle')}
              </p>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={isSaving}
          aria-pressed={confirmedNotice}
          data-confirmed={confirmedNotice ? 'true' : 'false'}
          data-testid={isLogistics ? 'confirm-logistics-btn' : 'confirm-descent-btn'}
          onClick={() => void onConfirmList()}
          className={`inline-flex w-full sm:w-auto min-h-[46px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition-all disabled:opacity-60 ${
            confirmedNotice
              ? 'bg-[#1F513B] text-[#F7F5ED] border border-[#263F35] ring-2 ring-[#263F35]/25'
              : 'bg-[#263F35] text-[#F7F5ED] hover:bg-[#1E332B]'
          }`}
        >
          {confirmedNotice && (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{confirmBtnLabel}</span>
        </button>
      </div>

      {/* Expected Waste List Summary (Check-in Stage) */}
      {isLogistics && (
        <div
          className="rounded-2xl border border-[#263F35]/12 bg-[#EAE9DD]/55 p-5 space-y-3"
          data-testid="expected-waste-panel"
        >
          <div>
            <h4 className="text-sm font-semibold text-[#263F35]">
              {t('cv.expectedWasteTitle')}
            </h4>
            <p className="text-xs text-[#3E5246] mt-0.5">
              {t('cv.expectedWasteSubtitle')}
            </p>
          </div>

          {expectedWaste.length === 0 ? (
            <p className="text-xs text-[#607565]">{t('cv.expectedWasteEmpty')}</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {expectedWaste.map((ew) => (
                <li
                  key={ew.id}
                  className="flex items-center justify-between rounded-xl border border-[#263F35]/10 bg-[#F7F5ED] px-3.5 py-2.5 text-sm"
                >
                  <span className="font-medium text-[#263F35]">
                    {t(`wasteClasses.${ew.class_name}`)}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#263F35]">
                    {ew.expected_quantity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
