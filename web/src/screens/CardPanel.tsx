// Панель карточки справа: путь, поля, участники, тред, история и (ниже) действия.
// Кнопки действий показывает CardActions по ответу cardRights(); решает всё равно база.
import { useCallback } from 'react';
import { cardHistory, cardRights, getsThread, holdReason, shownStatusId, threadUrl, type HistoryItem } from '../cards';
import { listCardMembers, listOnHoldChanges, listStatusChanges } from '../cardsApi';
import { useLoad } from '../hooks';
import { t } from '../i18n';
import { cardKindLabel, formatDateTime, statusCategoryLabel, viaLabel } from '../labels';
import type { Card, CardMember, StaffMe, Status } from '../types';
import { Drawer, ErrorText, Tag } from '../ui';
import { CardActions } from './CardActions';
import { cellName, personName, statusName, typeName, type WorkData } from './workData';

export function CardPanel({
  me,
  data,
  card,
  cards,
  cardsById,
  onOpen,
  onClose,
  onChanged,
}: {
  me: StaffMe;
  data: WorkData;
  card: Card;
  cards: Card[];
  cardsById: Map<string, Card>;
  onOpen: (id: string) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const cardId = card.id;
  const loadDetails = useCallback(async () => {
    const [members, statusChanges, holdChanges] = await Promise.all([
      listCardMembers(cardId),
      listStatusChanges(cardId),
      listOnHoldChanges(cardId),
    ]);
    return { members, statusChanges, holdChanges };
  }, [cardId]);
  const details = useLoad(loadDetails);

  const parent = card.parent_id ? (cardsById.get(card.parent_id) ?? null) : null;
  const kind = data.cardTypes.find((type) => type.id === card.card_type_id)?.kind ?? null;
  const stages = cards.filter((item) => item.parent_id === card.id).sort((a, b) => a.name.localeCompare(b.name));
  const hasStages = stages.some((stage) => !stage.is_archived);
  const ownStatus = data.statuses.find((status) => status.id === card.status_id);
  const shown = data.statuses.find((status) => status.id === shownStatusId(card));
  const rights = cardRights(me, card, { parent, kind, category: ownStatus?.category ?? null, hasStages });
  const project = data.projects.find((item) => item.id === card.project_id);
  const lane = data.lanes.find((item) => item.id === card.lane_id);
  const pipelineId = card.pipeline_id ?? parent?.pipeline_id ?? null;
  const pipeline = data.pipelines.find((item) => item.id === pipelineId);
  const members = details.data?.members ?? [];
  const url = threadUrl(card, parent);

  function changed() {
    onChanged();
    details.reload();
  }

  const path = [project?.name, lane?.name, parent?.name].filter((part): part is string => !!part);

  return (
    <Drawer title={card.name} onClose={onClose} wide>
      <div className="drawer-body card-panel">
        <div className="card-panel-head">
          <span className="cap">{path.join(' / ')}</span>
          <span className="card-panel-tags">
            {shown && <StatusTag status={shown} />}
            {card.is_on_hold && <Tag tone="warn">{t('card.onHold')}</Tag>}
            {card.is_archived && <Tag>{t('common.archived')}</Tag>}
            {!card.is_archived && parent?.is_archived && <Tag>{t('card.objectArchived')}</Tag>}
          </span>
        </div>

        <dl className="facts">
          <dt>{t('card.type')}</dt>
          <dd>
            {typeName(data, card.card_type_id)}
            {kind && <span className="muted"> · {cardKindLabel(kind)}</span>}
          </dd>
          <dt>{t('card.pipeline')}</dt>
          <dd>{pipeline?.name ?? t('common.dash')}</dd>
          <dt>{t('card.cell')}</dt>
          <dd>{cellName(data, card.cell_id)}</dd>
          <dt>{t('card.assignee')}</dt>
          <dd>{personName(data, card.assignee_id)}</dd>
          <dt>{t('card.reviewer')}</dt>
          <dd>
            {card.current_reviewer_id ? personName(data, card.current_reviewer_id) : t('card.noReviewer')}
            {card.current_reviewer_id && (
              <span className="muted"> · {card.reviewer_id ? t('card.reviewerOverride') : t('card.reviewerDefault')}</span>
            )}
          </dd>
          <dt>{t('card.executors')}</dt>
          <dd>{memberNames(data, members, 'executor')}</dd>
          <dt>{t('card.watchers')}</dt>
          <dd>{memberNames(data, members, 'watcher')}</dd>
          <dt>{t('card.status')}</dt>
          <dd>
            {statusName(data, shownStatusId(card))}
            {hasStages && <span className="muted"> · {t('card.statusFromStages')}</span>}
          </dd>
          <dt>{t('card.onHold')}</dt>
          <dd>
            {card.is_on_hold
              ? (holdReason(card, details.data?.holdChanges ?? []) ?? t('common.yes'))
              : t('common.no')}
          </dd>
          <dt>{t('card.thread')}</dt>
          <dd>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer">
                {parent && !card.discord_thread_id ? t('card.threadOfObject') : t('card.threadOpen')}
              </a>
            ) : getsThread(card, kind) || parent ? (
              <span className="muted">{t('card.threadNotYet')}</span>
            ) : (
              <span className="muted">{t('card.threadNone')}</span>
            )}
          </dd>
          <dt>{t('card.created')}</dt>
          <dd>
            {formatDateTime(card.created_at)}
            {card.created_by && <span className="muted"> · {personName(data, card.created_by)}</span>}
          </dd>
        </dl>

        {parent && (
          <section className="card-section">
            <h3 className="cap">{t('card.object')}</h3>
            <button type="button" className="link" onClick={() => onOpen(parent.id)}>
              {parent.name}
            </button>
          </section>
        )}

        {stages.length > 0 && (
          <section className="card-section">
            <h3 className="cap">{t('card.stages')}</h3>
            <ul className="card-list">
              {stages.map((stage) => (
                <li key={stage.id} className={stage.is_archived ? 'muted' : undefined}>
                  <button type="button" className="link" onClick={() => onOpen(stage.id)}>
                    {stage.name}
                  </button>
                  <span className="muted">
                    {' '}
                    · {statusName(data, shownStatusId(stage))} · {personName(data, stage.assignee_id)}
                  </span>
                  {stage.is_on_hold && <Tag tone="warn">{t('card.onHold')}</Tag>}
                  {stage.is_archived && <Tag>{t('common.archived')}</Tag>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <ErrorText error={details.error} />

        <CardActions
          // Поля форм берутся из карточки один раз: после принятого действия формы собираются
          // заново из свежей карточки, а отказ базы остаётся на экране (карточка не изменилась).
          key={[
            card.name,
            card.lane_id,
            card.cell_id,
            card.assignee_id,
            card.reviewer_id,
            card.status_id,
            card.is_on_hold,
            card.is_archived,
            members.length,
          ].join('|')}
          card={card}
          data={data}
          rights={rights}
          members={members}
          ownStatus={ownStatus ?? null}
          onChanged={changed}
        />

        <section className="card-section">
          <h3 className="cap">{t('card.history')}</h3>
          {details.data ? (
            <History data={data} items={cardHistory(details.data.statusChanges, details.data.holdChanges)} />
          ) : null}
        </section>
      </div>
    </Drawer>
  );
}

function StatusTag({ status }: { status: Status }) {
  const tone = status.category === 'done' ? 'ok' : status.category === 'review' ? 'accent' : 'neutral';
  return (
    <Tag tone={tone}>
      {status.name} · {statusCategoryLabel(status.category)}
    </Tag>
  );
}

function memberNames(data: WorkData, members: CardMember[], kind: CardMember['kind']): string {
  const names = members.filter((member) => member.kind === kind).map((member) => personName(data, member.person_id));
  return names.length > 0 ? names.join(', ') : t('common.dash');
}

function History({ data, items }: { data: WorkData; items: HistoryItem[] }) {
  if (items.length === 0) return <p className="muted">{t('card.historyEmpty')}</p>;
  return (
    <ul className="card-history">
      {items.map((item) => (
        <li key={`${item.kind}:${item.id}`}>
          <span className="muted nowrap">{formatDateTime(item.at)}</span>
          <span>
            {historyText(data, item)}
            <span className="muted">
              {' '}
              · {item.change.actor_person_id ? personName(data, item.change.actor_person_id) : t('history.system')} ·{' '}
              {viaLabel(item.change.via)}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function historyText(data: WorkData, item: HistoryItem): string {
  if (item.kind === 'status') {
    const to = statusName(data, item.change.to_status_id);
    return item.change.from_status_id
      ? t('card.history.status', { from: statusName(data, item.change.from_status_id), to })
      : t('card.history.created', { to });
  }
  if (item.change.is_on_hold) return t('card.history.hold', { reason: item.change.reason ?? '' });
  return item.change.reason ? t('card.history.releaseWith', { reason: item.change.reason }) : t('card.history.release');
}
