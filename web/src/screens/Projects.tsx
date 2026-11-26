import { useState, type FormEvent } from 'react';
import { createLane, createProject, listLanes, listProjects, updateLane, updateProject } from '../api';
import { useAction, useLoad } from '../hooks';
import { PROJECT_KINDS, PROJECT_KIND_LABEL } from '../labels';
import { moveUpdates, nextPosition } from '../order';
import type { Lane, Project, ProjectKind } from '../types';
import { ArchiveButton, EditableName, ErrorText, LoadState, MoveButtons, ShowArchived } from '../ui';

async function loadProjects() {
  const [projects, lanes] = await Promise.all([listProjects(), listLanes()]);
  return { projects, lanes };
}

type ProjectsData = Awaited<ReturnType<typeof loadProjects>>;

export function ProjectsSection({ canEdit }: { canEdit: boolean }) {
  const projects = useLoad(loadProjects);
  return (
    <LoadState data={projects.data} error={projects.error}>
      {(data) => <ProjectsList canEdit={canEdit} data={data} reload={projects.reload} />}
    </LoadState>
  );
}

function ProjectsList({ canEdit, data, reload }: { canEdit: boolean; data: ProjectsData; reload: () => void }) {
  const action = useAction();
  const [showArchived, setShowArchived] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ProjectKind>('client');
  const projects = data.projects.filter((project) => showArchived || !project.is_archived);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => createProject({ name: name.trim(), kind }))) {
      setName('');
      reload();
    }
  }

  return (
    <>
      <div className="section-head">
        <h3>Проекты и темы</h3>
        <ShowArchived checked={showArchived} onChange={setShowArchived} />
      </div>
      {canEdit && (
        <form className="inline-form add-row" onSubmit={add}>
          <input
            required
            maxLength={200}
            placeholder="Название проекта"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <select value={kind} aria-label="Вид проекта" onChange={(event) => setKind(event.target.value as ProjectKind)}>
            {PROJECT_KINDS.map((item) => (
              <option key={item} value={item}>
                {PROJECT_KIND_LABEL[item]}
              </option>
            ))}
          </select>
          <button type="submit" disabled={action.busy}>
            Добавить проект
          </button>
        </form>
      )}
      <ErrorText error={action.error} />
      {projects.length === 0 && <p className="muted">Проектов нет.</p>}
      {projects.map((project) => (
        <ProjectCard
          key={project.id}
          canEdit={canEdit}
          project={project}
          lanes={data.lanes.filter((lane) => lane.project_id === project.id && (showArchived || !lane.is_archived))}
          allLanes={data.lanes.filter((lane) => lane.project_id === project.id)}
          reload={reload}
        />
      ))}
    </>
  );
}

function ProjectCard({
  canEdit,
  project,
  lanes,
  allLanes,
  reload,
}: {
  canEdit: boolean;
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
    <div className={project.is_archived ? 'card dimmed' : 'card'}>
      <div className="section-head">
        <h4>
          <EditableName
            value={project.name}
            canEdit={canEdit}
            busy={action.busy}
            onSave={(next) => saveProject({ name: next })}
          />
        </h4>
        <span className="badge">{PROJECT_KIND_LABEL[project.kind]}</span>
        {project.is_archived && <span className="badge muted-badge">в архиве</span>}
        {canEdit && (
          <ArchiveButton
            archived={project.is_archived}
            busy={action.busy}
            onToggle={(archived) => void saveProject({ is_archived: archived })}
          />
        )}
      </div>
      <ErrorText error={action.error} />
      {lanes.length === 0 ? (
        <p className="muted">Тем нет.</p>
      ) : (
        <ul className="rows">
          {lanes.map((lane, index) => (
            <li key={lane.id} className={lane.is_archived ? 'dimmed' : undefined}>
              <span className="index">{index + 1}.</span>
              <EditableName
                value={lane.name}
                canEdit={canEdit}
                busy={action.busy}
                onSave={(next) => saveLane(lane.id, { name: next })}
              />
              {lane.is_archived && <span className="badge muted-badge">в архиве</span>}
              {canEdit && (
                <span className="row-actions">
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
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form className="inline-form" onSubmit={addLane}>
          <input
            required
            maxLength={200}
            placeholder="Новая тема"
            value={laneName}
            onChange={(event) => setLaneName(event.target.value)}
          />
          <button type="submit" disabled={action.busy}>
            Добавить тему
          </button>
        </form>
      )}
    </div>
  );
}
