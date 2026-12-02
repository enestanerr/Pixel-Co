// The security lens (docs/11 §3.3, decision 0025): the seven areas in order, each with its
// safeguards and risks side by side, a sentence that counts them, and what the checks could not
// look at and why. Findings the person closed stand apart and do not count. It never says "safe":
// the best it says is that it saw no problem where it looked. It is an early warning, not an audit.
import {
  formatList,
  type NotChecked,
  SECURITY_AREA_IDS,
  SEVERITIES,
  type SecurityArea,
  type SecurityLens,
} from '@seyir/core';
import { EvidenceList, SeverityChip, showOf, useFindingText } from '../findings.tsx';
import { areaCounts, catalogText } from '../findings-model.ts';
import { Glossed, useGloss } from '../gloss.tsx';
import { type Translate, useT } from '../i18n.ts';
import { href } from '../router.ts';
import { useUi } from '../store.ts';
import { Card, ToneIcon } from '../ui.tsx';
import { useMap, useNum } from './common.tsx';

/** The area's sentence: "Sırlar: 1 ciddi sorun, 2 önlem yerinde." */
function areaSentence(area: SecurityArea, t: Translate, num: (n: number) => string): string {
  const c = areaCounts(area);
  const parts: string[] = [];
  if (c.serious > 0) {
    parts.push(c.serious === 1 ? t('ui.sec.part.serious.one') : t('ui.sec.part.serious', { count: num(c.serious) }));
  }
  if (c.other > 0) {
    if (c.serious > 0) {
      parts.push(c.other === 1 ? t('ui.sec.part.otherMore.one') : t('ui.sec.part.otherMore', { count: num(c.other) }));
    } else {
      parts.push(c.other === 1 ? t('ui.sec.part.other.one') : t('ui.sec.part.other', { count: num(c.other) }));
    }
  }
  if (c.serious + c.other === 0) parts.push(t('ui.sec.part.noRisk'));
  if (c.safeguards > 0) {
    parts.push(
      c.safeguards === 1 ? t('ui.sec.part.safeguards.one') : t('ui.sec.part.safeguards', { count: num(c.safeguards) }),
    );
  }
  if (area.notChecked.length > 0) parts.push(t('ui.sec.part.notChecked'));
  return t('ui.sec.sentence', { area: t(`ui.sec.area.${area.id}`), parts: parts.join(', ') });
}

/** What a check could not look at, and why; outside requests that are off link to where they turn on. */
function NotCheckedLine({ item }: { item: NotChecked }) {
  const t = useT();
  const num = useNum();
  const lang = useUi((s) => s.lang);
  const { projectId } = useMap();
  const what = catalogText(lang, `finding.${item.rule}.notChecked`, undefined, item.rule);
  const why = t(`ui.sec.why.${item.why}`, { lang: item.lang ?? t('ui.sec.anyLang') });
  const line = t('ui.sec.notChecked.line', { what, why });
  return (
    <li className="[overflow-wrap:anywhere]" data-testid="sec-not-checked" data-rule={item.rule} data-why={item.why}>
      {item.count === undefined ? line : t('ui.sec.count', { what: line, count: num(item.count) })}
      {item.why === 'outbound-off' && (
        <>
          {' · '}
          <a
            href={href({ page: 'connection', projectId })}
            className="underline decoration-line underline-offset-2 hover:decoration-ink"
            data-testid="sec-outbound-link"
          >
            {t('ui.sec.outboundLink')}
          </a>
        </>
      )}
    </li>
  );
}

/** A finding in an area: its severity, its sentence (which shows it over the map) and its evidence. */
function AreaFinding({ finding }: { finding: SecurityArea['risks'][number] }) {
  const text = useFindingText();
  const voice = useUi((s) => s.voice);
  const { openFinding, openCode } = useMap();
  return (
    <li className="flex flex-col gap-1" data-testid="sec-finding" data-id={finding.id} data-kind={finding.kind}>
      <span className="flex flex-wrap items-baseline gap-x-1.5 [overflow-wrap:anywhere]">
        <SeverityChip finding={finding} testId="sec-finding-severity" />
        <button
          type="button"
          onClick={() => openFinding(finding.id)}
          className="rounded px-0.5 text-left font-medium underline decoration-line underline-offset-2 hover:decoration-ink"
          data-testid="sec-finding-open"
        >
          {text.title(finding)}
        </button>
        {voice === 'expert' && <code className="font-mono text-[11px] text-muted">{finding.rule}</code>}
      </span>
      {finding.evidence.length > 0 && <EvidenceList finding={finding} onShow={showOf(openCode)} prefix="sec" />}
    </li>
  );
}

function Area({ area }: { area: SecurityArea }) {
  const t = useT();
  const num = useNum();
  const name = t(`ui.sec.area.${area.id}`);
  const serious = areaCounts(area).serious > 0;
  const sentence = areaSentence(area, t, num);
  const [parts] = useGloss([sentence]) ?? [];
  return (
    <section
      aria-label={name}
      className="flex flex-col gap-2 rounded-md border border-line px-3 py-2"
      data-testid="sec-area"
      data-area={area.id}
    >
      <h3 className="font-semibold">{name}</h3>
      <p className="flex items-start gap-2 text-[13px]" data-testid="sec-area-sentence">
        <ToneIcon tone={serious ? 'risk' : area.risks.length > 0 ? 'wait' : 'info'} className="mt-[3px]" />
        <span>{parts ? <Glossed parts={parts} /> : sentence}</span>
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1" data-testid="sec-safeguards">
          <h4 className="text-[12px] font-semibold text-muted">{t('ui.sec.safeguards')}</h4>
          {area.safeguards.length === 0 ? (
            <p className="text-[13px] text-muted">{t('ui.sec.noSafeguards')}</p>
          ) : (
            <ul className="flex flex-col gap-2 text-[13px]">
              {area.safeguards.map((f) => (
                <AreaFinding key={f.id} finding={f} />
              ))}
            </ul>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1" data-testid="sec-risks">
          <h4 className="text-[12px] font-semibold text-muted">{t('ui.sec.risks')}</h4>
          {area.risks.length === 0 ? (
            <p className="text-[13px] text-muted">{t('ui.sec.noRisks')}</p>
          ) : (
            <ul className="flex flex-col gap-2 text-[13px]">
              {area.risks.map((f) => (
                <AreaFinding key={f.id} finding={f} />
              ))}
            </ul>
          )}
        </div>
      </div>
      {area.notChecked.length > 0 && (
        <div className="flex flex-col gap-0.5 border-t border-line pt-2 text-[13px]">
          <h4 className="text-[12px] font-semibold text-muted">{t('ui.sec.notChecked')}</h4>
          <ul className="ml-4 list-disc text-muted">
            {area.notChecked.map((n) => (
              <NotCheckedLine key={`${n.rule}:${n.why}:${n.lang ?? ''}`} item={n} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function Security({ view }: { view: SecurityLens }) {
  const t = useT();
  const num = useNum();
  const lang = useUi((s) => s.lang);
  const text = useFindingText();
  const { openFinding } = useMap();
  const byId = new Map(view.areas.map((a) => [a.id, a]));
  const areas = SECURITY_AREA_IDS.flatMap((id) => {
    const a = byId.get(id);
    return a ? [a] : [];
  });
  const counts = SEVERITIES.flatMap((s) => {
    const n = s === 'info' ? 0 : view.open[s];
    return n > 0 ? [t('ui.sec.openPart', { count: num(n), severity: t(`ui.sev.${s}`) })] : [];
  });
  return (
    <div className="flex flex-col gap-3" data-testid="lens-security-view">
      <Card title={t('ui.lens.security')} testId="sec-summary">
        <p className="flex items-start gap-2" data-testid="sec-headline">
          <ToneIcon tone={counts.length > 0 ? 'risk' : 'info'} className="mt-[3px]" />
          {counts.length > 0 ? t('ui.sec.open', { parts: formatList(counts, lang) }) : t('ui.sec.best')}
        </p>
        <p className="mt-1 text-[12px] text-muted" data-testid="sec-early">
          {t('ui.sec.early')}
        </p>
      </Card>
      <div className="flex flex-col gap-2" data-testid="sec-areas">
        {areas.map((a) => (
          <Area key={a.id} area={a} />
        ))}
      </div>
      {view.dismissed.length > 0 && (
        <Card title={t('ui.sec.dismissed')} testId="sec-dismissed">
          <p className="mb-1 text-[12px] text-muted">{t('ui.sec.dismissedNote')}</p>
          <ul className="flex flex-col gap-1.5 text-[13px]">
            {view.dismissed.map((f) => (
              <li
                key={f.id}
                className="flex flex-col [overflow-wrap:anywhere]"
                data-testid="sec-dismissed-item"
                data-id={f.id}
              >
                <span className="flex flex-wrap items-baseline gap-x-1.5">
                  <SeverityChip finding={f} testId="sec-dismissed-severity" />
                  <button
                    type="button"
                    onClick={() => openFinding(f.id)}
                    className="rounded px-0.5 text-left underline decoration-line underline-offset-2 hover:decoration-ink"
                    data-testid="sec-dismissed-open"
                  >
                    {text.title(f)}
                  </button>
                </span>
                {f.dismissed && (
                  <span className="text-[12px] text-muted">{t('ui.sec.reason', { reason: f.dismissed.reason })}</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
