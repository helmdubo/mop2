// Раздел «Work»: доска и дерево одного проекта, общие фильтры, панель карточки и «New object».
// Что показать, решает модуль cards.ts; что разрешено — база.
import { useCallback, useState } from 'react';
import { ANY, NONE, NO_FILTERS, assigneesOf, canCreateCards, indexById, isArtistOnly, pickProject, seesAllCards, type WorkFilters } from '../cards';
import { listProjectCards } from '../cardsApi';
import { useLoad } from '../hooks';
import { t } from '../i18n';
import type { Card, StaffMe } from '../types';
import { ErrorText, LoadState, Page, ShowArchived } from '../ui';
import { BoardView } from './Board';
import { CardPanel } from './CardPanel';
import { NewObjectDrawer } from './NewObject';
import { TreeView } from './Tree';
import { loadWorkData, type WorkData } from './workData';

export type WorkView = 'board' | 'tree';

// Последний выбранный проект запоминается в этом браузере. Хранилище может быть недоступно
// (приватное окно, запрет сайта): тогда просто не запоминаем.
const PROJECT_KEY = 'mop.work.project';

function readRememberedProject(): string | null {
  try {
    return window.localStorage.getItem(PROJECT_KEY);
  } catch {
    return null;
  }
}

function rememberProject(id: string): void {
  try {
    window.localStorage.setItem(PROJECT_KEY, id);
  } catch {
    // Не запомнили — не страшно.
  }
}

export function WorkScreen({ me, view }: { me: StaffMe; view: WorkView }) {
  const data = useLoad(loadWorkData);
  const [choice, setChoice] = useState<string | null>(readRememberedProject);
  const [adding, setAdding] = useState(false);
  const title = view === 'board' ? t('nav.board') : t('nav.tree');
  const project = data.data ? pickProject(data.data.projects, choice) : null;

  return (
    <Page
      crumbs={[{ label: t('nav.group.work') }, { label: title }]}
      title={title}
      tag={
        <span className="view-switch" role="group" aria-label={t('work.view')}>
          {(['board', 'tree'] as const).map((item) => (
            <a
              key={item}
              href={`#${item}`}
              className={view === item ? 'active' : undefined}
              aria-current={view === item ? 'page' : undefined}
            >
              {item === 'board' ? t('nav.board') : t('nav.tree')}
            </a>
          ))}
        </span>
      }
      action={
        canCreateCards(me) &&
        project && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            {t('work.newObject')}
          </button>
        )
      }
    >
      <LoadState data={data.data} error={data.error}>
        {(loaded) =>
          project ? (
            <ProjectWork
              key={project.id}
              me={me}
              view={view}
              data={loaded}
              projectId={project.id}
              adding={adding}
              onAddClosed={() => setAdding(false)}
              onProject={(id) => {
                rememberProject(id);
                setChoice(id);
              }}
            />
          ) : (
            <p className="muted">{t('work.noProjects')}</p>
          )
        }
      </LoadState>
    </Page>
  );
}

function ProjectWork({
  me,
  view,
  data,
  projectId,
  adding,
  onAddClosed,
  onProject,
}: {
  me: StaffMe;
  view: WorkView;
  data: WorkData;
  projectId: string;
  adding: boolean;
  onAddClosed: () => void;
  onProject: (id: string) => void;
}) {
  const loadCards = useCallback(() => listProjectCards(projectId), [projectId]);
  const cards = useLoad(loadCards);
  const [filters, setFilters] = useState<WorkFilters>(NO_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);
  const list: Card[] = cards.data ?? [];
  // Карточка могла пропасть из видимых (перенесли в другую ячейку, сняли с человека): тогда её
  // нет в списке, и панель просто не показывается.
  const open = openId ? (list.find((card) => card.id === openId) ?? null) : null;

  const lanes = data.lanes.filter((lane) => lane.project_id === projectId);
  const projects = data.projects.filter((project) => !project.is_archived || project.id === projectId);
  const set = (patch: Partial<WorkFilters>) => setFilters((previous) => ({ ...previous, ...patch }));

  return (
    <>
      <div className="toolbar filters">
        <label className="filter">
          <span className="cap">{t('work.project')}</span>
          <select value={projectId} onChange={(event) => onProject(event.target.value)}>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>
        <label className="filter">
          <span className="cap">{t('work.lane')}</span>
          <select value={filters.laneId} onChange={(event) => set({ laneId: event.target.value })}>
            <option value={ANY}>{t('work.allLanes')}</option>
            {lanes.map((lane) => (
              <option key={lane.id} value={lane.id}>
                {lane.name}
              </option>
            ))}
          </select>
        </label>
        <label className="filter">
          <span className="cap">{t('work.cell')}</span>
          <select value={filters.cellId} onChange={(event) => set({ cellId: event.target.value })}>
            <option value={ANY}>{t('work.allCells')}</option>
            <option value={NONE}>{t('work.noCell')}</option>
            {data.cells.map((cell) => (
              <option key={cell.id} value={cell.id}>
                {cell.name}
              </option>
            ))}
          </select>
        </label>
        <label className="filter">
          <span className="cap">{t('work.assignee')}</span>
          <select value={filters.assigneeId} onChange={(event) => set({ assigneeId: event.target.value })}>
            <option value={ANY}>{t('work.everyone')}</option>
            <option value={NONE}>{t('work.notAssigned')}</option>
            {assigneesOf(list, data.persons).map((person) => (
              <option key={person.id} value={person.id}>
                {person.display_name}
              </option>
            ))}
          </select>
        </label>
        <ShowArchived checked={filters.showArchived} onChange={(showArchived) => set({ showArchived })} />
        <span className="fill" />
        <span className="hint">{isArtistOnly(me) ? t('work.viewOnly') : t('work.dragHint')}</span>
      </div>
      <ErrorText error={cards.error} />
      {cards.data === undefined ? null : view === 'board' ? (
        <BoardView
          me={me}
          data={data}
          lanes={lanes}
          cards={list}
          filters={filters}
          seesAll={seesAllCards(me)}
          projectPmId={data.projects.find((project) => project.id === projectId)?.pm_person_id ?? null}
          onOpen={setOpenId}
          onChanged={cards.reload}
        />
      ) : (
        <TreeView data={data} lanes={lanes} cards={list} filters={filters} onOpen={setOpenId} />
      )}
      {open && (
        <CardPanel
          key={open.id}
          me={me}
          data={data}
          card={open}
          cards={list}
          cardsById={indexById(list)}
          onOpen={setOpenId}
          onClose={() => setOpenId(null)}
          onChanged={cards.reload}
        />
      )}
      {adding && (
        <NewObjectDrawer
          me={me}
          data={data}
          lanes={lanes}
          defaultLaneId={filters.laneId === ANY ? null : filters.laneId}
          onCancel={onAddClosed}
          onDone={() => {
            onAddClosed();
            cards.reload();
          }}
        />
      )}
    </>
  );
}
