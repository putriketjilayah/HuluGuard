import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Minus, Plus, Scale, ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type {
  DescentWasteItem,
  ExpectedWasteItem,
  ExpeditionRecord,
  VerificationRecord,
  VerificationStatusCode,
  WasteClassId,
} from '../types/huluguard';
import {
  buildDescentComparisonRows,
  classifyDescentOutcome,
  computePointsForStatus,
} from '../utils/descentVerificationDomain';
import { PostStampCard } from './PostStampCard';

const ALL_WASTE_CLASSES: WasteClassId[] = [
  'plastic_bottle',
  'plastic_packaging',
  'metal_can',
  'carton_packaging',
  'disposable_container',
  'glass',
  'glass_waste',
  'plastic',
  'other_waste',
];

interface DescentComparisonPanelProps {
  expedition: ExpeditionRecord;
  expectedWaste: ExpectedWasteItem[];
  reportedDescent: DescentWasteItem[];
  descentStamp: VerificationRecord | null;
  postName: string;
  qrPayloadDigest: string;
  readOnly?: boolean;
  onFinalizeDescent?: (params: {
    expedition: ExpeditionRecord;
    officerCounts: Partial<Record<WasteClassId, number>>;
    finalDecision: VerificationStatusCode;
    verificationNote: string;
    postName: string;
    qrPayloadDigest: string;
  }) => Promise<boolean>;
}

export const DescentComparisonPanel: React.FC<DescentComparisonPanelProps> = ({
  expedition,
  expectedWaste,
  reportedDescent,
  descentStamp,
  postName,
  qrPayloadDigest,
  readOnly = false,
  onFinalizeDescent,
}) => {
  const { t } = useI18n();
  const [officerCounts, setOfficerCounts] = useState<Partial<Record<WasteClassId, number>>>({});
  const [extraClass, setExtraClass] = useState<WasteClassId>('plastic_bottle');
  const [finalDecision, setFinalDecision] = useState<VerificationStatusCode>('MATCH');
  const [decisionTouched, setDecisionTouched] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Reset officer working draft when switching expedition
  useEffect(() => {
    const initialCounts: Partial<Record<WasteClassId, number>> = {};
    for (const item of reportedDescent) {
      initialCounts[item.class_name] =
        (initialCounts[item.class_name] ?? 0) + item.quantity;
    }
    setOfficerCounts(initialCounts);
    setDecisionTouched(false);
    setNote('');
    setError(null);
    setSavedBanner(false);
  }, [expedition.id]);

  // If hiker newly updates reportedDescent while not yet verified, sync defaults if untouched
  useEffect(() => {
    if (expedition.descent_status === 'VERIFIED_DESCENT') return;
    setOfficerCounts((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      const next: Partial<Record<WasteClassId, number>> = {};
      for (const item of reportedDescent) {
        next[item.class_name] = (next[item.class_name] ?? 0) + item.quantity;
      }
      return next;
    });
  }, [reportedDescent, expedition.descent_status]);

  const rows = useMemo(() => {
    if (
      (readOnly || expedition.descent_status === 'VERIFIED_DESCENT') &&
      descentStamp?.comparison_snapshot &&
      descentStamp.comparison_snapshot.length > 0
    ) {
      return descentStamp.comparison_snapshot;
    }
    return buildDescentComparisonRows({
      expectedWaste,
      reportedDescent,
      officerCounts,
    });
  }, [
    readOnly,
    expedition.descent_status,
    descentStamp,
    expectedWaste,
    reportedDescent,
    officerCounts,
  ]);

  const summary = useMemo(() => classifyDescentOutcome(rows), [rows]);

  useEffect(() => {
    if (!decisionTouched) {
      setFinalDecision(summary.suggestedStatus);
    }
  }, [summary.suggestedStatus, decisionTouched]);

  const activePoints = computePointsForStatus(finalDecision);
  const isVerified = expedition.descent_status === 'VERIFIED_DESCENT';
  const canInspect = expedition.checkin_status === 'VERIFIED_CHECKIN';

  const handleAdjustCount = (className: WasteClassId, delta: number) => {
    setSavedBanner(false);
    setError(null);
    setOfficerCounts((prev) => {
      const current =
        typeof prev[className] === 'number'
          ? prev[className]!
          : rows.find((r) => r.class_name === className)?.reported_quantity ?? 0;
      return {
        ...prev,
        [className]: Math.max(0, current + delta),
      };
    });
  };

  const handleAddExtraClass = () => {
    setSavedBanner(false);
    setError(null);
    setOfficerCounts((prev) => ({
      ...prev,
      [extraClass]: Math.max(1, (prev[extraClass] ?? 0) + 1),
    }));
  };

  const handleSubmit = async () => {
    if (!onFinalizeDescent) return;
    setError(null);
    setSavedBanner(false);

    const needsNote =
      finalDecision === 'REVIEW' || finalDecision !== summary.suggestedStatus;
    if (needsNote && note.trim().length < 3) {
      setError(t('descentVerify.errorNoteRequired'));
      return;
    }

    setSubmitting(true);
    try {
      const ok = await onFinalizeDescent({
        expedition,
        officerCounts,
        finalDecision,
        verificationNote: note,
        postName,
        qrPayloadDigest,
      });
      if (ok) {
        setSavedBanner(true);
        setNote('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const formatDiff = (diff: number) => {
    if (diff > 0) return `+${diff}`;
    return `${diff}`;
  };

  const buildReasonText = () => {
    if (summary.suggestedStatus === 'REVIEW') {
      return t('descentVerify.statusReasonREVIEW', {
        shortfall: summary.shortfallCount,
      });
    }
    if (summary.suggestedStatus === 'PLUS_ONE') {
      return t('descentVerify.statusReasonPLUS_ONE', {
        extra: summary.extraCount,
      });
    }
    return t('descentVerify.statusReasonMATCH', {
      verified: summary.totalVerified,
      expected: summary.totalExpected,
    });
  };

  return (
    <div
      data-testid="descent-comparison-panel"
      className="border-t border-[#263F35]/10 pt-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#263F35]">
            <Scale className="h-4 w-4 text-[#263F35]" aria-hidden="true" />
            <h3>
              {readOnly
                ? t('descentVerify.hikerResultTitle')
                : t('descentVerify.sectionTitle')}
            </h3>
          </div>
          <p className="text-xs text-[#3E5246] mt-0.5">
            {t('descentVerify.sectionSubtitle')}
          </p>
        </div>

        {isVerified && expedition.verification_status && (
          <div className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-3 py-1.5 text-xs font-semibold text-[#263F35]">
            {t(`statuses.verification.${expedition.verification_status}`)} ·{' '}
            {t('descentVerify.pointsBadge', { points: expedition.points_earned })}
          </div>
        )}
      </div>

      {descentStamp && <PostStampCard verification={descentStamp} />}

      {savedBanner && (
        <div
          data-testid="descent-finalized-banner"
          className="rounded-xl border border-[#263F35]/20 bg-[#EAE9DD]/75 px-4 py-3 flex items-center gap-2 text-xs font-semibold text-[#263F35]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('descentVerify.finalizedNotice')}</span>
        </div>
      )}

      {!readOnly && !canInspect && !isVerified && (
        <div className="rounded-xl border border-[#B78D68]/40 bg-[#EAE9DD]/60 px-4 py-3 flex items-start gap-2.5 text-xs text-[#3E5246]">
          <ShieldAlert className="h-4 w-4 text-[#8C623D] shrink-0 mt-0.5" aria-hidden="true" />
          <span>{t('descentVerify.checkinPrereqNotice')}</span>
        </div>
      )}

      {/* Per-Class Comparison Rows */}
      <div className="rounded-xl border border-[#263F35]/12 bg-[#EAE9DD]/35 overflow-hidden">
        {rows.length === 0 ? (
          <p className="p-4 text-xs text-[#607565]">{t('descentVerify.emptyRowsNotice')}</p>
        ) : (
          <div className="divide-y divide-[#263F35]/10">
            {rows.map((row) => (
              <div
                key={row.class_name}
                data-testid={`comparison-row-${row.class_name}`}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-[#F7F5ED]/80"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#263F35]">
                      {t(`wasteClasses.${row.class_name}`)}
                    </span>
                    {row.officer_corrected && (
                      <span className="text-[11px] font-medium text-[#8C623D]">
                        · {t('descentVerify.correctedTag')}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#607565]">
                    <span>
                      {t('descentVerify.colExpected')}:{' '}
                      <strong className="font-mono text-[#263F35]">
                        {row.expected_quantity}
                      </strong>
                    </span>
                    <span>
                      {t('descentVerify.colReported')}:{' '}
                      <strong className="font-mono text-[#263F35]">
                        {row.reported_quantity}
                      </strong>
                    </span>
                    <span>
                      {t('descentVerify.colDiff')}:{' '}
                      <strong
                        className={`font-mono ${
                          row.difference < 0
                            ? 'text-[#8C3B2B]'
                            : row.difference > 0
                            ? 'text-[#263F35]'
                            : 'text-[#607565]'
                        }`}
                      >
                        {formatDiff(row.difference)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-center">
                  <span className="text-[11px] text-[#607565] mr-1">
                    {t('descentVerify.colOfficerCount')}:
                  </span>
                  {!readOnly && !isVerified && canInspect ? (
                    <div className="inline-flex items-center rounded-xl border border-[#263F35]/20 bg-[#F7F5ED]">
                      <button
                        type="button"
                        aria-label={`${t('cv.decreaseQtyAria', {
                          name: t(`wasteClasses.${row.class_name}`),
                        })}`}
                        onClick={() => handleAdjustCount(row.class_name, -1)}
                        className="flex h-10 w-10 items-center justify-center text-[#263F35] hover:bg-[#EAE9DD] rounded-l-xl"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span
                        data-testid={`officer-count-${row.class_name}`}
                        className="w-10 text-center font-mono text-sm font-bold tabular-nums text-[#263F35]"
                      >
                        {row.verified_quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`${t('cv.increaseQtyAria', {
                          name: t(`wasteClasses.${row.class_name}`),
                        })}`}
                        onClick={() => handleAdjustCount(row.class_name, 1)}
                        className="flex h-10 w-10 items-center justify-center text-[#263F35] hover:bg-[#EAE9DD] rounded-r-xl"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <span className="font-mono text-sm font-bold tabular-nums text-[#263F35]">
                      {row.verified_quantity}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Officer Controls */}
      {!readOnly && !isVerified && canInspect && (
        <div className="rounded-xl border border-[#263F35]/15 bg-[#EAE9DD]/45 p-4 space-y-4">
          {/* Add extra class found physically */}
          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <div className="flex-1">
              <label
                htmlFor="officer-extra-class-select"
                className="block text-xs font-medium text-[#263F35]"
              >
                {t('descentVerify.addExtraClassLabel')}
              </label>
              <select
                id="officer-extra-class-select"
                value={extraClass}
                onChange={(e) => setExtraClass(e.target.value as WasteClassId)}
                className="mt-1 w-full min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3 py-2 text-xs text-[#263F35] focus:border-[#263F35] focus:outline-none"
              >
                {ALL_WASTE_CLASSES.map((cls) => (
                  <option key={cls} value={cls}>
                    {t(`wasteClasses.${cls}`)}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleAddExtraClass}
              className="min-h-[44px] rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-4 py-2 text-xs font-medium text-[#263F35] hover:bg-[#EAE9DD] shrink-0"
            >
              {t('descentVerify.addExtraClassBtn')}
            </button>
          </div>

          {/* Suggested Status & Points Preview */}
          <div className="rounded-xl border border-[#263F35]/12 bg-[#F7F5ED] p-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-[#607565]">{t('descentVerify.suggestedLabel')}: </span>
                <strong className="text-[#263F35]">
                  {t(`statuses.verification.${summary.suggestedStatus}`)} (
                  {summary.suggestedStatus})
                </strong>
              </div>
              <div className="flex items-center gap-1.5 font-semibold text-[#263F35]">
                <Award className="h-3.5 w-3.5 text-[#607565]" aria-hidden="true" />
                <span>
                  {t('descentVerify.pointsPreviewLabel')}:{' '}
                  {t('descentVerify.pointsBadge', { points: activePoints })}
                </span>
              </div>
            </div>
            <p className="text-xs text-[#3E5246]">{buildReasonText()}</p>
            <p className="text-[11px] text-[#607565]">{t('descentVerify.pointsRuleHint')}</p>
          </div>

          {/* Final Officer Decision Selector */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#263F35]">
              {t('descentVerify.finalDecisionLabel')}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(['MATCH', 'REVIEW', 'PLUS_ONE'] as VerificationStatusCode[]).map(
                (statusCode) => {
                  const active = finalDecision === statusCode;
                  return (
                    <button
                      key={statusCode}
                      type="button"
                      data-testid={`decision-btn-${statusCode}`}
                      onClick={() => {
                        setDecisionTouched(true);
                        setFinalDecision(statusCode);
                        setError(null);
                      }}
                      className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-semibold border transition-colors ${
                        active
                          ? statusCode === 'REVIEW'
                            ? 'border-[#8C3B2B] bg-[#8C3B2B] text-[#F7F5ED]'
                            : 'border-[#263F35] bg-[#263F35] text-[#F7F5ED]'
                          : 'border-[#263F35]/20 bg-[#F7F5ED] text-[#263F35] hover:bg-[#EAE9DD]'
                      }`}
                    >
                      {t(`statuses.verification.${statusCode}`)} ({statusCode})
                    </button>
                  );
                }
              )}
            </div>
          </div>

          {/* Note Input */}
          <div>
            <label
              htmlFor="officer-descent-note"
              className="block text-xs font-medium text-[#263F35]"
            >
              {t('descentVerify.officerNoteLabel')}
            </label>
            <textarea
              id="officer-descent-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('descentVerify.officerNotePlaceholder')}
              className="mt-1.5 w-full rounded-xl border border-[#263F35]/20 bg-[#F7F5ED] px-3.5 py-2 text-sm text-[#263F35] focus:border-[#263F35] focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[#8C3B2B]">
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={submitting}
            data-testid="finalize-descent-btn"
            onClick={() => void handleSubmit()}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#263F35] px-4 py-2.5 text-sm font-medium text-[#F7F5ED] transition-colors hover:bg-[#1E332B] disabled:opacity-50"
          >
            <Award className="h-4 w-4" aria-hidden="true" />
            <span>{t('descentVerify.finalizeBtn')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
