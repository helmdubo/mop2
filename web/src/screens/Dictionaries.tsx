import type { StaffMe } from '../types';
import { CardTypesSection } from './CardTypes';
import { PipelinesSection } from './Pipelines';
import { ProjectsSection } from './Projects';
import { StatusesSection } from './Statuses';

type SectionKey = 'statuses' | 'card-types' | 'pipelines' | 'projects';

// Какое включённое действие из «кто я» открывает кнопки правки раздела. Это подсказка интерфейса:
// изменение всё равно проверяет база.
const SECTIONS: { key: SectionKey; label: string; permission: string }[] = [
  { key: 'statuses', label: 'Статусы', permission: 'edit_dictionaries' },
  { key: 'card-types', label: 'Типы карточек', permission: 'edit_dictionaries' },
  { key: 'pipelines', label: 'Пайплайны', permission: 'edit_dictionaries' },
  { key: 'projects', label: 'Проекты и темы', permission: 'manage_projects' },
];

export function DictionariesScreen({ me, section }: { me: StaffMe; section: string | null }) {
  const current = SECTIONS.find((item) => item.key === section) ?? SECTIONS[0];
  if (!current) return null;
  const canEdit = me.permissions.includes(current.permission);

  let body;
  switch (current.key) {
    case 'card-types':
      body = <CardTypesSection canEdit={canEdit} />;
      break;
    case 'pipelines':
      body = <PipelinesSection canEdit={canEdit} />;
      break;
    case 'projects':
      body = <ProjectsSection canEdit={canEdit} />;
      break;
    default:
      body = <StatusesSection canEdit={canEdit} />;
  }

  return (
    <section>
      <h2>Справочники</h2>
      <nav className="subtabs" aria-label="Справочники">
        {SECTIONS.map((item) => (
          <a
            key={item.key}
            href={`#dictionaries/${item.key}`}
            className={item.key === current.key ? 'active' : undefined}
          >
            {item.label}
          </a>
        ))}
      </nav>
      {!canEdit && <p className="muted">Только просмотр: менять этот справочник вашей роли не разрешено.</p>}
      {body}
    </section>
  );
}
