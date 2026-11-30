import { useState, type FormEvent } from 'react';
import {
  createLane,
  createProject,
  listAssignments,
  listLanes,
  listPersons,
  listProjects,
  updateLane,
  updateProject,
} from '../api';
import { pmCandidates } from '../cards';
import { setProjectPm } from '../cardsApi';
import { useAction, useLoad } from '../hooks';
import { t } from '../i18n';
import { PROJECT_KINDS, projectKindLabel } from '../labels';
import { moveUpdates, nextPosition } from '../order';
import type { Lane, Project, ProjectKind } from '../types';
import {
  ArchiveButton,
  Block,
  DrawerForm,
  EditableName,
  ErrorText,
  LoadState,
  MoveButtons,
  Page,
  ShowArchived,
  Tag,
} from '../ui';

async function loadProjects() {
  const [projects, lanes, persons, assignments] = await Promise.all([
    listProjects(),
    listLanes(),
    listPersons(),
    listAssignments(),
  ]);
  return { projects, lanes, persons, assignments };
}

type ProjectsData = Awaited<ReturnType<typeof loadProjects>>;

export function ProjectsScreen({ canEdit, isFounder }: { canEdit: boolean; isFounder: boolean }) {
  const projects = useLoad(loadProjects);
  const [adding, setAdding] = useState(false);
  return (
    <Page
      crumbs={[{ label: t('nav.group.dictionaries') }, { label: t('nav.projects') }]}
      title={t('nav.projects')}
      action={
        canEdit && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            {t('projects.add')}
          </button>
        )
      }
    >
      {!canEdit && <p className="notice">{t('common.readOnly')}</p>}
      <LoadState data={projects.data} error={projects.error}>
        {(data) => <ProjectsList canEdit={canEdit} isFounder={isFounder} data={data} reload={projects.reload} />}
      </LoadState>
      {adding && (
        <AddProjectDrawer
          onCancel={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            projects.reload();
          }}
        />
      )}
    </Page>
  );
}

function AddProjectDrawer({ onCancel, onDone }: { onCancel: () => void; onDone: () => void }) {
  const action = useAction();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ProjectKind>('client');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => createProject({ name: name.trim(), kind }))) onDone();
  }

  return (
    <DrawerForm
      title={t('projects.newTitle')}
      submitLabel={t('common.add')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('projects.name')}</span>
        <input required autoFocus maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        <span>{t('projects.kind')}</span>
        <select value={kind} onChange={(event) => setKind(event.target.value as ProjectKind)}>
          {PROJECT_KINDS.map((item) => (
            <option key={item} value={item}>
              {projectKindLabel(item)}
            </option>
          ))}
        </select>
      </label>
    </DrawerForm>
  );
}

function ProjectsList({
  canEdit,
  isFounder,
  data,
  reload,
}: {
  canEdit: boolean;
  isFounder: boolean;
  data: ProjectsData;
  reload: () => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const projects = data.projects.filter((project) => showArchived || !project.is_archived);

  return (
    <>
      <div className="toolbar">
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      {projects.length === 0 && <p className="muted">{t('projects.empty')}</p>}
      {projects.map((project) => (
        <ProjectBlock
          key={project.id}
          canEdit={canEdit}
          isFounder={isFounder}
          data={data}
          project={project}
          lanes={data.lanes.filter((lane) => lane.project_id === project.id && (showArchived || !lane.is_archived))}
          allLanes={data.lanes.filter((lane) => lane.project_id === project.id)}
          reload={reload}
        />
      ))}
    </>
  );
}

function ProjectBlock({
  canEdit,
  isFounder,
  data,
  project,
  lanes,
  allLanes,
  reload,
}: {
  canEdit: boolean;
  isFounder: boolean;
  data: ProjectsData;
  project: Project;
  lanes: Lane[];
  allLanes: Lane[];
  reload: () => void;
}) {
  const action = useAction();
  const [laneName, setLaneName] = useState('');

  async function saveProject(patch: { name?: string; is_archived?: boolean }): Promise<boolean> {
    const ok = await action.run(() => updateProject(project.id, patch));
    if (ok) reload();
    return ok;
  }

  async function saveLane(id: string, patch: { name?: string; is_archived?: boolean }): Promise<boolean> {
    const ok = await action.run(() => updateLane(id, patch));
    if (ok) reload();
    return ok;
  }

  async function addLane(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() =>
      createLane({ project_id: project.id, name: laneName.trim(), position: nextPosition(allLanes) }),
    );
    if (ok) {
      setLaneName('');
      reload();
    }
  }

  async function move(index: number, delta: -1 | 1) {
    const updates = moveUpdates(lanes, index, delta);
    await action.run(async () => {
      for (const update of updates) await updateLane(update.item.id, { position: update.position });
    });
    reload();
  }

  return (
    <Block
      className={project.is_archived ? 'is-archived' : undefined}
      title={
        <>
          <EditableName
            value={project.name}
            canEdit={canEdit}
            busy={action.busy}
            onSave={(next) => saveProject({ name: next })}
          />
          <Tag tone="accent">{projectKindLabel(project.kind)}</Tag>
          {project.is_archived && <Tag>{t('common.archived')}</Tag>}
        </>
      }
      actions={
        canEdit && (
          <ArchiveButton
            archived={project.is_archived}
            busy={action.busy}
            onToggle={(archived) => void saveProject({ is_archived: archived })}
          />
        )
      }
    >
      <ErrorText error={action.error} />
      <ProjectPm isFounder={isFounder} data={data} project={project} reload={reload} />
      {lanes.length === 0 ? (
        <p className="muted">{t('projects.lanesEmpty')}</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th className="narrow">#</th>
              <th>{t('projects.lanes')}</th>
              {canEdit && <th />}
            </tr>
          </thead>
          <tbody>
            {lanes.map((lane, index) => (
              <tr key={lane.id} className={lane.is_archived ? 'dimmed' : undefined}>
                <td className="narrow muted">{index + 1}</td>
                <td>
                  <EditableName
                    value={lane.name}
                    canEdit={canEdit}
                    busy={action.busy}
                    onSave={(next) => saveLane(lane.id, { name: next })}
                  />
                  {lane.is_archived && <Tag>{t('common.archived')}</Tag>}
                </td>
                {canEdit && (
                  <td className="actions">
                    <MoveButtons
                      index={index}
                      count={lanes.length}
                      busy={action.busy}
                      onMove={(delta) => void move(index, delta)}
                    />
                    <ArchiveButton
                      archived={lane.is_archived}
                      busy={action.busy}
                      onToggle={(archived) => void saveLane(lane.id, { is_archived: archived })}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canEdit && (
        <form className="inline-form add-row" onSubmit={addLane}>
          <input
            required
            maxLength={200}
            placeholder={t('projects.newLane')}
            aria-label={t('projects.newLane')}
            value={laneName}
            onChange={(event) => setLaneName(event.target.value)}
          />
          <button type="submit" disabled={action.busy}>
            {t('projects.addLane')}
          </button>
        </form>
      )}
    </Block>
  );
}

// PM проекта: видят все, ставит и снимает только Founder (функция project_set_pm).
function ProjectPm({
  isFounder,
  data,
  project,
  reload,
}: {
  isFounder: boolean;
  data: ProjectsData;
  project: Project;
  reload: () => void;
}) {
  const action = useAction();
  const current = project.pm_person_id ?? '';
  const [pmId, setPmId] = useState(current);
  const name = data.persons.find((person) => person.id === current)?.display_name;

  if (!isFounder) {
    return (
      <p>
        <span className="muted">{t('projects.pm')}: </span>
        {name ?? t('projects.pmNotSet')}
      </p>
    );
  }

  const candidates = pmCandidates(data.persons, data.assignments);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => setProjectPm(project.id, pmId || null))) reload();
  }

  return (
    <>
      <form className="inline-form" onSubmit={submit}>
        <label className="inline-label">
          <span className="muted">{t('projects.pm')}</span>
          <select value={pmId} onChange={(event) => setPmId(event.target.value)}>
            <option value="">{t('projects.pmNotSet')}</option>
            {current && !candidates.some((person) => person.id === current) && (
              <option value={current}>{name ?? t('common.dash')}</option>
            )}
            {candidates.map((person) => (
              <option key={person.id} value={person.id}>
                {person.display_name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="small" disabled={action.busy || pmId === current}>
          {t('common.save')}
        </button>
      </form>
      <ErrorText error={action.error} />
    </>
  );
}
