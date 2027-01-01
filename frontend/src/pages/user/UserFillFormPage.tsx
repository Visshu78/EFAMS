import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Lock,
  Printer,
  RotateCcw,
  Save,
  ScanLine,
  Send,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, ApiError, downloadAuthenticatedReport } from '../../lib/api';
import { DynamicFormRenderer } from '../../components/forms/DynamicFormRenderer';
import { PageHeader, StatusBadge, formatDateTime } from '../../components/ui/SharedComponents';
import { FormSchemaDocument, FormSectionConfig } from '../../types/models';

export const UserFillFormPage: React.FC = () => {
  const { user } = useAuth();
  const { formId } = useParams<{ formId: string }>();
  const navigate = useNavigate();
  const backPath = user?.role === 'ADMIN' ? '/admin/my-forms' : '/user/dashboard';

  const [formContext, setFormContext] = useState<any | null>(null);
  const [sectionsState, setSectionsState] = useState<Record<string, any>>({});

  // Guided step-by-step index (0..sections.length-1), or 'ALL' if user toggles single-page
  const [currentStepIdx, setCurrentStepIdx] = useState<number>(0);
  const [showAllAtOnce, setShowAllAtOnce] = useState<boolean>(false);
  const [reviewMode, setReviewMode] = useState<boolean>(false);
  const [confirmFinalLock, setConfirmFinalLock] = useState<boolean>(false);

  const [savingDraft, setSavingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pullingBack, setPullingBack] = useState(false);
  const [extractingOcr, setExtractingOcr] = useState(false);
  const [sourceMode, setSourceMode] = useState<'DIGITAL' | 'OCR_ASSISTED'>('DIGITAL');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [banner, setBanner] = useState<string | null>(null);

  const loadForm = async () => {
    if (!formId) return;
    const data = await apiRequest(`/feedback-forms/${formId}`);
    setFormContext(data);
    if (data.is_locked && data.submission?.response_json?.sections) {
      setSectionsState(data.submission.response_json.sections);
    } else if (data.draft_response_json?.sections) {
      setSectionsState(data.draft_response_json.sections);
    }
  };

  useEffect(() => {
    loadForm();
  }, [formId]);

  if (!formContext) {
    return (
      <div className="card-surface p-8 text-center text-sm text-muted">
        Loading equipment form...
      </div>
    );
  }

  const schema: FormSchemaDocument = formContext.template_version.schema_json;
  const sections = schema.sections || [];
  const totalSections = sections.length;
  const isLocked: boolean = formContext.is_locked;

  const validateSections = (targetSections: FormSectionConfig[]): string[] => {
    const errs: string[] = [];
    for (const sec of targetSections) {
      const sData = sectionsState[sec.id] || {};
      const secReq = Boolean(sec.required);

      if (sec.kind === 'FIELD_GROUP') {
        for (const fld of sec.fields) {
          const val = sData[fld.id];
          const empty = val === undefined || val === null || String(val).trim() === '';
          if (secReq && fld.required && empty) {
            errs.push(`"${fld.label}" is required in ${sec.title}.`);
          } else if (!empty && fld.field_type === 'number' && Number.isNaN(Number(val))) {
            errs.push(`"${fld.label}" must be a valid number.`);
          }
        }
      } else if (sec.kind === 'LONG_TEXT') {
        const txt = typeof sData === 'string' ? sData : sData.text || '';
        if (secReq && !txt.trim()) {
          errs.push(`Please enter remarks for "${sec.title}".`);
        }
      } else if (sec.kind === 'DYNAMIC_TABLE') {
        const cells = sData.cells || {};
        for (const row of sec.rows) {
          const rCells = cells[row.id] || {};
          for (const col of sec.columns) {
            const cVal = rCells[col.id];
            const empty = cVal === undefined || cVal === null || String(cVal).trim() === '';
            if (secReq && row.required && col.required && empty) {
              errs.push(`"${row.label} → ${col.header}" is required in ${sec.title}.`);
            }
          }
        }
      } else if (sec.kind === 'RATING_MATRIX') {
        const ratings = sData.ratings || {};
        for (const param of sec.parameters) {
          const rVal = Number(ratings[param.id]);
          if (secReq && param.required && (!rVal || rVal < 1 || rVal > 5)) {
            errs.push(`Please select a 1–5 rating for "${param.label}".`);
          }
        }
      }
    }
    return errs;
  };

  const handleSaveDraft = async () => {
    if (!formId || isLocked) return;
    setSavingDraft(true);
    setValidationErrors([]);
    try {
      await apiRequest(`/feedback-forms/${formId}/draft`, {
        method: 'PUT',
        body: JSON.stringify({ response_json: { sections: sectionsState } }),
      });
      setBanner('Draft saved.');
    } catch (err) {
      if (err instanceof ApiError) setValidationErrors([err.message]);
    } finally {
      setSavingDraft(false);
    }
  };

  const handleNextStep = () => {
    // Validate current section before advancing so mistakes are caught early and gently
    const currentSec = sections[currentStepIdx];
    if (currentSec) {
      const stepErrs = validateSections([currentSec]);
      if (stepErrs.length > 0) {
        setValidationErrors(stepErrs);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }
    setValidationErrors([]);
    if (currentStepIdx < totalSections - 1) {
      setCurrentStepIdx(currentStepIdx + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      handleProceedToReview();
    }
  };

  const handleProceedToReview = () => {
    const errs = validateSections(sections);
    if (errs.length > 0) {
      setValidationErrors(errs);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setValidationErrors([]);
    setReviewMode(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOcrFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !formId) return;
    setExtractingOcr(true);
    setValidationErrors([]);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest(`/feedback-forms/${formId}/ocr-extract`, {
        method: 'POST',
        body: fd,
      });
      setSectionsState(res.sections || {});
      setSourceMode('OCR_ASSISTED');
      setCurrentStepIdx(0);
      setBanner(
        `Handwritten answers extracted in ${res.elapsed_seconds}s and saved to draft. Please review each section before final submission.`
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setValidationErrors([err.message]);
      } else {
        setValidationErrors(['Failed to extract handwritten scan.']);
      }
    } finally {
      setExtractingOcr(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFinalSubmit = async () => {
    if (!formId || !confirmFinalLock) return;
    setSubmitting(true);
    setValidationErrors([]);
    try {
      await apiRequest(`/feedback-forms/${formId}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          response_json: { sections: sectionsState },
          confirm_final_lock: true,
          source_mode: sourceMode,
        }),
      });
      setReviewMode(false);
      await loadForm();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err instanceof ApiError) {
        setValidationErrors(err.errors || [err.message]);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePullBack = async () => {
    if (!formId) return;
    if (!window.confirm('Pull back this submitted form to editable draft so you can revise and resubmit?')) {
      return;
    }
    setPullingBack(true);
    setValidationErrors([]);
    try {
      await apiRequest(`/feedback-forms/${formId}/pull-back`, { method: 'POST' });
      await loadForm();
      setReviewMode(false);
      setConfirmFinalLock(false);
      setBanner('Form pulled back to editable draft. Make your changes and resubmit when ready.');
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err) {
      if (err instanceof ApiError) setValidationErrors([err.message]);
    } finally {
      setPullingBack(false);
    }
  };

  const activeSec = sections[currentStepIdx];

  return (
    <div className="max-w-4xl mx-auto">
      <div className="mb-3">
        <button
          onClick={() => navigate(backPath)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to My Forms
        </button>
      </div>

      <PageHeader
        title={`${formContext.equipment.equipment_name} (${formContext.equipment.equipment_identifier})`}
        description={`${formContext.equipment.category_name} • Distribution ${formContext.distribution.reference_code}`}
        actions={<StatusBadge status={formContext.status} />}
      />

      {/* Returned / Rejected by Admin Banner */}
      {!isLocked && formContext.review_remarks && (
        <div className="mb-5 p-4 rounded-xl bg-crimson/10 border border-crimson/35 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-crimson shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-crimson">Returned by Admin for Revision</p>
            <p className="text-xs text-ink mt-1">{formContext.review_remarks}</p>
          </div>
        </div>
      )}

      {/* Clean Locked / Approval Banner */}
      {isLocked && formContext.submission && (
        <div className="mb-6 p-4 rounded-xl bg-sage-bg border border-olive/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Lock className="w-5 h-5 text-olive shrink-0" />
            <div>
              <p className="text-sm font-bold text-sage-text">
                {formContext.submission.approval_status === 'APPROVED'
                  ? `Approved & Permanently Locked (${formContext.submission.submission_reference})`
                  : `Submitted • Pending Admin Approval (${formContext.submission.submission_reference})`}
              </p>
              <p className="text-xs text-muted">
                Submitted on {formatDateTime(formContext.submission.submitted_at)}
                {formContext.submission.reviewed_by_name &&
                  ` • Approved by ${formContext.submission.reviewed_by_name}`}
              </p>
              {formContext.submission.review_remarks && (
                <p className="text-xs text-ink mt-1">
                  Admin Note: {formContext.submission.review_remarks}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge
              status={
                formContext.submission.approval_status === 'APPROVED'
                  ? 'APPROVED'
                  : 'PENDING_APPROVAL'
              }
            />
            {formContext.can_pull_back && (
              <button
                type="button"
                disabled={pullingBack}
                onClick={handlePullBack}
                className="btn-secondary py-1.5 px-3 text-xs border-crimson/40 text-crimson hover:bg-crimson hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {pullingBack ? 'Pulling Back...' : 'Pull Back for Edit'}
              </button>
            )}
          </div>
        </div>
      )}

      {banner && !isLocked && (
        <div className="mb-4 p-3 rounded bg-sage-bg text-sage-text border border-olive/30 text-sm font-medium flex justify-between">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="text-xs underline">
            Close
          </button>
        </div>
      )}

      {validationErrors.length > 0 && (
        <div className="mb-5 p-4 rounded-md bg-crimson/10 border border-crimson/40 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-bold text-crimson">
            <AlertTriangle className="w-4 h-4" />
            Please complete the required fields:
          </div>
          <ul className="list-disc list-inside text-xs text-crimson space-y-1">
            {validationErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Printable Form & Handwritten Scan Auto-Fill Bar */}
      {!isLocked && !reviewMode && (
        <div className="card-surface p-4 mb-4 bg-subtle/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-ink">
              Paper & Handwritten Scan Workflow
            </p>
            <p className="text-xs text-muted mt-0.5">
              Download the printable form for offline handwriting, or upload a completed scan to auto-fill answers via offline OCR.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedReport(
                  `/feedback-forms/${formId}/printable-pdf`,
                  `${formContext.equipment.equipment_identifier}_printable_form.pdf`
                )
              }
              className="btn-secondary py-1.5 px-3 text-xs"
              title="Download printable A4 assessment form (B&W PDF)"
            >
              <Printer className="w-3.5 h-3.5" />
              Download Printable Form
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/png,image/jpeg,image/webp"
              onChange={handleOcrFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={extractingOcr}
              onClick={() => fileInputRef.current?.click()}
              className="btn-primary py-1.5 px-3 text-xs"
            >
              <ScanLine className="w-3.5 h-3.5" />
              {extractingOcr ? 'Extracting Handwriting...' : 'Upload Handwritten Scan'}
            </button>
          </div>
        </div>
      )}

      {/* Guided Stepper Bar (shown when filling) */}
      {!isLocked && !reviewMode && (
        <div className="card-surface p-4 mb-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted">
              {showAllAtOnce
                ? `Showing All ${totalSections} Sections`
                : `Step ${currentStepIdx + 1} of ${totalSections}: ${activeSec?.title || ''}`}
            </span>
            <button
              type="button"
              onClick={() => setShowAllAtOnce(!showAllAtOnce)}
              className="text-xs font-semibold text-olive underline"
            >
              {showAllAtOnce ? 'Switch to Step-by-Step View' : 'Show All Sections on One Page'}
            </button>
          </div>

          {!showAllAtOnce && (
            <div className="flex flex-wrap gap-1.5">
              {sections.map((s, idx) => {
                const isCurrent = idx === currentStepIdx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setValidationErrors([]);
                      setCurrentStepIdx(idx);
                    }}
                    className={`px-2.5 py-1 rounded text-xs font-semibold border transition-colors ${
                      isCurrent
                        ? 'bg-olive text-white border-olive'
                        : 'bg-subtle text-ink border-khakiborder hover:bg-chrome'
                    }`}
                  >
                    {idx + 1}. {s.title.length > 18 ? `${s.title.slice(0, 18)}…` : s.title}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Review Banner */}
      {reviewMode && !isLocked && (
        <div className="mb-5 p-4 rounded-md bg-chrome border border-gold">
          <h3 className="text-sm font-bold text-ink">Review Your Answers Before Submitting</h3>
          <p className="text-xs text-muted mt-0.5">
            Check all {totalSections} sections below. After submission, answers are locked.
          </p>
        </div>
      )}

      {/* Form Renderer */}
      <DynamicFormRenderer
        schema={schema}
        value={sectionsState}
        onChange={setSectionsState}
        readOnly={isLocked || reviewMode}
        activeSectionFilter={
          isLocked || reviewMode || showAllAtOnce ? null : activeSec?.id || null
        }
      />

      {/* Clean Navigation & Submit Footer */}
      {!isLocked && (
        <div className="mt-6 card-surface p-4 sm:p-5">
          {!reviewMode ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                {!showAllAtOnce && currentStepIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setValidationErrors([]);
                      setCurrentStepIdx(currentStepIdx - 1);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="btn-secondary"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Previous
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={savingDraft}
                  className="btn-secondary"
                >
                  <Save className="w-4 h-4" />
                  {savingDraft ? 'Saving...' : 'Save Draft'}
                </button>

                {showAllAtOnce || currentStepIdx === totalSections - 1 ? (
                  <button type="button" onClick={handleProceedToReview} className="btn-primary">
                    <CheckCircle2 className="w-4 h-4" />
                    Review & Submit
                  </button>
                ) : (
                  <button type="button" onClick={handleNextStep} className="btn-primary">
                    Next Section
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <label className="flex items-start gap-3 p-3.5 rounded bg-subtle border border-khakiborder cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmFinalLock}
                  onChange={(e) => setConfirmFinalLock(e.target.checked)}
                  className="accent-olive w-4 h-4 mt-0.5"
                />
                <span className="text-sm font-semibold text-ink">
                  I confirm that my feedback for{' '}
                  <span className="text-olive">{formContext.equipment.equipment_identifier}</span>{' '}
                  is accurate and ready for final locked submission.
                </span>
              </label>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setReviewMode(false)}
                  className="btn-secondary"
                >
                  Edit Answers
                </button>
                <button
                  type="button"
                  disabled={!confirmFinalLock || submitting}
                  onClick={handleFinalSubmit}
                  className="btn-primary"
                >
                  <Send className="w-4 h-4" />
                  {submitting ? 'Submitting...' : 'Submit Final Feedback'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
