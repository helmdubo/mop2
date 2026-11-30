// Действия на панели карточки. Каждое показано только тому, кому его даёт база (cardRights), и
// каждое — вызов функции базы; её отказ показывается рядом с кнопкой как есть.
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  assigneeCandidates,
  memberCandidates,
  personOptions,
  reviewerCandidates,
  type CardRights,
  type PersonOption,
} from '../cards';
import {
  addCardMember,
  addStage,
  archiveCard,
  holdCard,
  releaseCard,
  removeCardMember,
  requeueCard,
  setCardAssignee,
  setCardCell,
  setCardReviewer,
  setCardStatus,
  takeCard,
  unarchiveCard,
  updateCard,
} from '../cardsApi';
import { useAction, type Action } from '../hooks';
import { t } from '../i18n';
import type { Card, CardMember, CardMemberKind, Status } from '../types';
import { ErrorText, optional } from '../ui';
import { personName, type WorkData } from './workData';

type Props = {
  card: Card;
  data: WorkData;
  meId: string | null;
  rights: CardRights;
  members: CardMember[];
  ownStatus: Status | null;
  onChanged: () => void;
};

export function CardActions({ card, data, meId, rights, members, ownStatus, onChanged }: Props) {
  const any = Object.values(rights).some(Boolean);
  if (!any) return null;
  return (
    <section className="card-section card-actions">
      <h3 className="cap">{t('card.actions')}</h3>
      {/* Каждая форма берёт значения из карточки один раз. key — поля карточки, которые она
          показывает: после принятого действия заново собирается только форма, чьё поле поменялось,
          а набранное в соседних строках остаётся. */}
      {rights.take && <TakeAction card={card} data={data} meId={meId} onChanged={onChanged} />}
      {rights.requeue && <RequeueAction card={card} onChanged={onChanged} />}
      {rights.setStatus && ownStatus && (
        <StatusAction key={card.status_id} card={card} data={data} status={ownStatus} onChanged={onChanged} />
      )}
      {rights.edit && <EditAction key={`${card.name}|${card.lane_id}`} card={card} data={data} onChanged={onChanged} />}
      {rights.addStage && <AddStageAction card={card} data={data} onChanged={onChanged} />}
      {rights.distribute && <CellAction key={card.cell_id ?? ''} card={card} data={data} onChanged={onChanged} />}
      {rights.assign && <PeopleActions card={card} data={data} members={members} onChanged={onChanged} />}
      {(rights.hold || rights.release) && <HoldAction key={String(card.is_on_hold)} card={card} onChanged={onChanged} />}
      {(rights.archive || rights.restore) && <ArchiveAction card={card} onChanged={onChanged} />}
    </section>
  );
}

// Строка действия: подпись, поля, кнопка и ошибка базы под ними.
function ActionForm({
  label,
  action,
  submit,
  onSubmit,
  children,
}: {
  label: string;
  action: Action;
  submit: string;
  onSubmit: () => Promise<unknown>;
  children?: ReactNode;
}) {
  async function handle(event: FormEvent) {
    event.preventDefault();
    await action.run(onSubmit);
  }
  return (
    <form className="action-row" onSubmit={handle}>
      <span className="field-label">{label}</span>
      <span className="action-controls">
        {children}
        <button type="submit" className="small" disabled={action.busy}>
          {submit}
        </button>
      </span>
      <ErrorText error={action.error} />
    </form>
  );
}

// Выполнить действие и обновить доску и панель, если база его приняла.
function useCardAction(onChanged: () => void): Action {
  const action = useAction();
  return {
    ...action,
    run: async (fn) => {
      const ok = await action.run(fn);
      if (ok) onChanged();
      return ok;
    },
  };
}

// Взять в работу: подпись говорит, за кого начинает человек, если он не ответственный.
function TakeAction({ card, data, meId, onChanged }: { card: Card; data: WorkData; meId: string | null; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const label =
    card.assignee_id !== null && card.assignee_id === meId
      ? t('card.take.label')
      : t('card.take.forLabel', { name: personName(data, card.assignee_id) });
  return <ActionForm label={label} action={action} submit={t('card.take')} onSubmit={() => takeCard(card.id)} />;
}

function RequeueAction({ card, onChanged }: { card: Card; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  return (
    <ActionForm label={t('card.requeue.label')} action={action} submit={t('card.requeue')} onSubmit={() => requeueCard(card.id)} />
  );
}

function StatusAction({ card, data, status, onChanged }: { card: Card; data: WorkData; status: Status; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const [statusId, setStatusId] = useState(card.status_id);
  const options = data.statuses
    .filter((item) => item.category === status.category && (!item.is_archived || item.id === card.status_id))
    .sort((a, b) => a.position - b.position);
  return (
    <ActionForm
      label={t('card.setStatus')}
      action={action}
      submit={t('common.save')}
      onSubmit={() => setCardStatus(card.id, statusId)}
    >
      <select value={statusId} onChange={(event) => setStatusId(event.target.value)} aria-label={t('card.setStatus')}>
        {options.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </ActionForm>
  );
}

function EditAction({ card, data, onChanged }: { card: Card; data: WorkData; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const [name, setName] = useState(card.name);
  const [laneId, setLaneId] = useState(card.lane_id);
  const lanes = data.lanes.filter(
    (lane) => lane.project_id === card.project_id && (!lane.is_archived || lane.id === card.lane_id),
  );
  return (
    <ActionForm
      label={card.parent_id ? t('card.rename') : t('card.renameMove')}
      action={action}
      submit={t('common.save')}
      onSubmit={() => updateCard(card.id, name.trim(), card.parent_id ? null : laneId)}
    >
      <input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} aria-label={t('card.name')} />
      {!card.parent_id && (
        <select value={laneId} onChange={(event) => setLaneId(event.target.value)} aria-label={t('work.lane')}>
          {lanes.map((lane) => (
            <option key={lane.id} value={lane.id}>
              {lane.name}
            </option>
          ))}
        </select>
      )}
    </ActionForm>
  );
}

function AddStageAction({ card, data, onChanged }: { card: Card; data: WorkData; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const [typeId, setTypeId] = useState('');
  const inPipeline = data.pipelineStages
    .filter((stage) => stage.pipeline_id === card.pipeline_id)
    .sort((a, b) => a.position - b.position)
    .map((stage) => stage.card_type_id);
  const stageTypes = data.cardTypes
    .filter((type) => type.kind === 'stage' && !type.is_archived)
    .sort((a, b) => {
      const ia = inPipeline.indexOf(a.id);
      const ib = inPipeline.indexOf(b.id);
      if (ia !== ib) return (ia === -1 ? Infinity : ia) - (ib === -1 ? Infinity : ib);
      return a.name.localeCompare(b.name);
    });
  return (
    <ActionForm label={t('card.addStage')} action={action} submit={t('common.add')} onSubmit={() => addStage(card.id, typeId)}>
      <select required value={typeId} onChange={(event) => setTypeId(event.target.value)} aria-label={t('card.addStage')}>
        <option value="">{t('pipelines.chooseStage')}</option>
        {stageTypes.map((type) => (
          <option key={type.id} value={type.id}>
            {type.name}
          </option>
        ))}
      </select>
    </ActionForm>
  );
}

function CellAction({ card, data, onChanged }: { card: Card; data: WorkData; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const [cellId, setCellId] = useState(card.cell_id ?? '');
  const cells = data.cells.filter((cell) => !cell.is_archived || cell.id === card.cell_id);
  return (
    <ActionForm
      label={t('card.moveCell')}
      action={action}
      submit={t('common.save')}
      onSubmit={() => setCardCell(card.id, cellId || null)}
    >
      <select value={cellId} onChange={(event) => setCellId(event.target.value)} aria-label={t('card.moveCell')}>
        <option value="">{t('work.noCell')}</option>
        {cells.map((cell) => (
          <option key={cell.id} value={cell.id}>
            {cell.name}
          </option>
        ))}
      </select>
      <span className="hint">{t('card.moveCellHint')}</span>
    </ActionForm>
  );
}

function PeopleActions({
  card,
  data,
  members,
  onChanged,
}: {
  card: Card;
  data: WorkData;
  members: CardMember[];
  onChanged: () => void;
}) {
  return (
    <>
      <AssigneeAction key={`${card.assignee_id ?? ''}|${card.cell_id ?? ''}`} card={card} data={data} onChanged={onChanged} />
      <ReviewerAction key={card.reviewer_id ?? ''} card={card} data={data} onChanged={onChanged} />
      <MembersAction card={card} data={data} members={members} onChanged={onChanged} />
    </>
  );
}

// Варианты списка; стоящий сейчас человек, которого среди подходящих нет, — с пометкой.
function PersonChoices({ options, outsideKey }: { options: PersonOption[]; outsideKey: 'card.notInCell' | 'card.notCellLead' }) {
  return (
    <>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.outside ? t(outsideKey, { name: option.name }) : option.name}
        </option>
      ))}
    </>
  );
}

function AssigneeAction({ card, data, onChanged }: { card: Card; data: WorkData; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const [assigneeId, setAssigneeId] = useState(card.assignee_id ?? '');
  const options = personOptions(assigneeCandidates(data.persons, data.assignments, card.cell_id), card.assignee_id, data.persons);
  return (
    <ActionForm
      label={t('card.setAssignee')}
      action={action}
      submit={t('common.save')}
      onSubmit={() => setCardAssignee(card.id, assigneeId || null)}
    >
      <select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} aria-label={t('card.setAssignee')}>
        <option value="">{t('work.notAssigned')}</option>
        <PersonChoices options={options} outsideKey="card.notInCell" />
      </select>
      {!card.cell_id && <span className="hint">{t('card.assigneeNeedsCell')}</span>}
    </ActionForm>
  );
}

function ReviewerAction({ card, data, onChanged }: { card: Card; data: WorkData; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const [reviewerId, setReviewerId] = useState(card.reviewer_id ?? '');
  const options = personOptions(reviewerCandidates(data.persons, data.assignments), card.reviewer_id, data.persons);
  return (
    <ActionForm
      label={t('card.setReviewer')}
      action={action}
      submit={t('common.save')}
      onSubmit={() => setCardReviewer(card.id, reviewerId || null)}
    >
      <select value={reviewerId} onChange={(event) => setReviewerId(event.target.value)} aria-label={t('card.setReviewer')}>
        <option value="">{t('card.reviewerDefaultOption')}</option>
        <PersonChoices options={options} outsideKey="card.notCellLead" />
      </select>
    </ActionForm>
  );
}

function MembersAction({
  card,
  data,
  members,
  onChanged,
}: {
  card: Card;
  data: WorkData;
  members: CardMember[];
  onChanged: () => void;
}) {
  const add = useCardAction(onChanged);
  const remove = useCardAction(onChanged);
  const [memberId, setMemberId] = useState('');
  const [kind, setKind] = useState<CardMemberKind>('executor');
  const memberIds = new Set(members.map((member) => member.person_id));
  const candidates = memberCandidates(data.persons, data.assignments, kind).filter(
    (person) => person.id !== card.assignee_id && !memberIds.has(person.id),
  );

  return (
    <>
      <div className="action-row">
        <span className="field-label">{t('card.members')}</span>
        {members.length === 0 ? (
          <span className="muted">{t('card.membersEmpty')}</span>
        ) : (
          <ul className="card-list">
            {members.map((member) => (
              <li key={member.person_id}>
                {personName(data, member.person_id)}
                <span className="muted"> · {t(member.kind === 'executor' ? 'cardMember.executor' : 'cardMember.watcher')} </span>
                <button
                  type="button"
                  className="link"
                  disabled={remove.busy}
                  onClick={() => void remove.run(() => removeCardMember(card.id, member.person_id))}
                >
                  {t('card.removeMember')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <ErrorText error={remove.error} />
      </div>

      <ActionForm
        label={t('card.addMember')}
        action={add}
        submit={t('common.add')}
        onSubmit={async () => {
          await addCardMember(card.id, memberId, kind);
          setMemberId('');
        }}
      >
        <select value={kind} onChange={(event) => setKind(event.target.value as CardMemberKind)} aria-label={t('card.memberKind')}>
          <option value="executor">{t('cardMember.executor')}</option>
          <option value="watcher">{t('cardMember.watcher')}</option>
        </select>
        <select required value={memberId} onChange={(event) => setMemberId(event.target.value)} aria-label={t('card.addMember')}>
          <option value="">{t('card.choosePerson')}</option>
          {candidates.map((person) => (
            <option key={person.id} value={person.id}>
              {person.display_name}
            </option>
          ))}
        </select>
      </ActionForm>
    </>
  );
}

function HoldAction({ card, onChanged }: { card: Card; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  const [text, setText] = useState('');
  if (card.is_on_hold) {
    return (
      <ActionForm
        label={t('card.release')}
        action={action}
        submit={t('card.release')}
        onSubmit={() => releaseCard(card.id, text.trim() || null)}
      >
        <input maxLength={500} value={text} placeholder={optional(t('card.comment'))} aria-label={t('card.comment')} onChange={(event) => setText(event.target.value)} />
      </ActionForm>
    );
  }
  return (
    <ActionForm label={t('card.hold')} action={action} submit={t('card.hold')} onSubmit={() => holdCard(card.id, text.trim())}>
      <input required maxLength={500} value={text} placeholder={t('card.holdReason')} aria-label={t('card.holdReason')} onChange={(event) => setText(event.target.value)} />
    </ActionForm>
  );
}

function ArchiveAction({ card, onChanged }: { card: Card; onChanged: () => void }) {
  const action = useCardAction(onChanged);
  return card.is_archived ? (
    <ActionForm label={t('card.restoreLabel')} action={action} submit={t('common.unarchive')} onSubmit={() => unarchiveCard(card.id)} />
  ) : (
    <ActionForm label={t('card.archiveLabel')} action={action} submit={t('common.archive')} onSubmit={() => archiveCard(card.id)} />
  );
}
