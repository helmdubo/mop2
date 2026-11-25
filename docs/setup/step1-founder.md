# Шаг 1: что настроить Founder

Это делается один раз, после того как ветка `feature/core` слита в `main`. До слияния тестовой базе нечего показывать: схема и данные попадают туда только из `main`.

Ключи и пароли в чат не присылайте. Агентам они не нужны.

Порядок важен: сначала сайт (у него появится адрес), потом вход через Google (ему нужен этот адрес).

| № | Что | Где | Сколько времени |
| --- | --- | --- | --- |
| 1 | Секреты тестовой базы | GitHub | Готово 2026-11-25 |
| 2 | Тестовый сайт | Cloudflare | 10 минут |
| 3 | Адрес сайта в настройках входа | Supabase | 3 минуты |
| 4 | Ключи входа через Google | Google Cloud и Supabase | 15–20 минут |
| 5 | Проверить загрузку тестовых данных | GitHub | 2 минуты |

## 1. Секреты тестовой базы (уже сделано)

На GitHub в репозитории `mop2` → **Settings → Secrets and variables → Actions** лежат три секрета:

- `MOP_TEST_DB_URL` — строка подключения Session pooler с паролем базы mop-test;
- `MOP_TEST_SECRET_KEY` — секретный ключ `sb_secret_…` проекта mop-test;
- `MOP_TEST_USERS_PASSWORD` — пароль тестовых учётных записей (не короче 12 символов, буквы и цифры).

Если пароль короче 12 символов или без цифр, задача загрузки остановится и напишет, что поменять. Тогда замените секрет: на той же странице нажмите на `MOP_TEST_USERS_PASSWORD` → **Update secret**.

## 2. Тестовый сайт на Cloudflare

1. Зарегистрируйтесь на https://dash.cloudflare.com/sign-up (бесплатный тариф Free) или войдите.
2. В меню слева откройте **Workers & Pages** (в новых версиях панели — **Compute (Workers) → Workers & Pages**).
3. Нажмите **Create application**, затем выберите **GitHub** (подключение репозитория).
4. Cloudflare попросит доступ к GitHub. Разрешите и в настройке доступа выберите **Only select repositories** → `mop2`. Больше ничего не открывайте.
5. Выберите репозиторий `mop2` в списке.
6. Заполните настройки проекта:
   - **Project name / Worker name:** `mop-test` (точно так: имя должно совпадать с файлом настроек в репозитории);
   - **Production branch / Git branch:** `main`;
   - **Root directory:** оставьте пустым или `/` (корень репозитория);
   - **Build command:** `npm run build -w web`;
   - **Deploy command:** оставьте как предложено: `npx wrangler deploy`.
7. Нажмите **Save and Deploy** (или **Deploy**). Первая сборка идёт пару минут.
8. Когда сборка закончится, Cloudflare покажет адрес сайта вида `https://mop-test.<ваше-имя>.workers.dev`. Скопируйте его и пришлите мне: этот адрес не секретный, он нужен для шагов 3 и 4 и для сценария приёмки.

Если сборка упала, пришлите мне текст последних строк журнала сборки (**Deployments** → неудачная сборка → **View build log**).

## 3. Адрес сайта в настройках входа Supabase

1. Откройте https://supabase.com/dashboard и проект **mop-test** (в адресной строке `bndgsvllvpelswvdrrma`).
2. Слева **Authentication → URL Configuration**.
3. **Site URL:** вставьте адрес сайта из шага 2, например `https://mop-test.<ваше-имя>.workers.dev`. Нажмите **Save**.
4. **Redirect URLs** → **Add URL**, добавьте по одному:
   - `https://mop-test.<ваше-имя>.workers.dev/**`
   - `http://localhost:5173/**` (для проверки сайта на компьютере разработчика)
5. Там же, в **Authentication → Sign In / Providers → Email**, проверьте, что включено **Confirm email**. Оно защищает от входа под чужой почтой; выключать его нельзя.

## 4. Вход через Google

### 4.1. Google Cloud

1. Откройте https://console.cloud.google.com. Вверху выберите проект или создайте новый: **Select a project → New project**, имя например `MOP`.
2. Откройте https://console.cloud.google.com/auth/overview и нажмите **Get started**.
3. **Branding** (оформление):
   - **App name:** `MOP` (без слова Google);
   - **User support email:** ваша почта;
   - **Developer contact information:** ваша почта;
   - остальное можно не заполнять.
4. **Audience** (кто может входить): **External**. Вариант Internal не подходит: он пускает только сотрудников одной организации Google Workspace, а у студии почты разные. Вариант Personal тоже не выбирайте: он пускает только вас и не меняется потом.
5. Статус публикации оставьте **Testing**. В разделе **Audience → Test users** нажмите **Add users** и добавьте свою почту Google. Для приложения, которое спрашивает только имя и почту, Google разрешает вход и без списка, но с вашей почтой в списке надёжнее.
6. **Data Access → Add or remove scopes:** отметьте только `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` и нажмите **Update**, затем **Save**. Других разрешений не добавляйте: с ними Google потребует долгую проверку приложения.
7. **Clients → Create client:**
   - **Application type:** `Web application`;
   - **Name:** `MOP test`;
   - **Authorized JavaScript origins → Add URI:** адрес сайта из шага 2 без `/` в конце, например `https://mop-test.<ваше-имя>.workers.dev`;
   - **Authorized redirect URIs → Add URI:** `https://bndgsvllvpelswvdrrma.supabase.co/auth/v1/callback`. Сверьте этот адрес с тем, что показывает Supabase на шаге 4.2, пункт 3: они должны совпасть буква в букву;
   - флажок про AI-агента не ставьте;
   - нажмите **Create**.
8. Google покажет **Client ID** и **Client secret**. Секрет показывается **один раз**: сразу перейдите к шагу 4.2 и вставьте его в Supabase. В чат его не присылайте.

### 4.2. Supabase

1. В проекте **mop-test**: **Authentication → Sign In / Providers → Google**.
2. Включите переключатель **Enable Sign in with Google**.
3. Здесь же показан **Callback URL (for OAuth)**. Он должен совпадать с адресом из шага 4.1, пункт 7.
4. Вставьте **Client ID** и **Client Secret** из Google.
5. **Skip nonce check** не включайте.
6. Нажмите **Save**.

Изменения в Google начинают действовать через 5 минут — несколько часов. Если сразу после настройки Google пишет `redirect_uri_mismatch` или `origin_mismatch`, подождите и проверьте адреса из пункта 7.

## 5. Проверить загрузку тестовых данных

После слияния в `main` на GitHub сама запускается задача **«Тестовые данные mop-test»**: она ждёт, пока Supabase применит схему, и загружает выдуманных людей, ячейки, проекты и пять тестовых учётных записей.

1. Откройте https://github.com/helmdubo/mop2/actions.
2. Слева выберите **«Тестовые данные mop-test»**. У последнего запуска должна стоять зелёная галочка.
3. Если стоит красный крестик, откройте запуск и пришлите мне название шага, на котором он остановился. Руками в базе ничего не меняйте.

Запустить загрузку заново можно там же: **Run workflow → Branch: main → Run workflow**. Она ничего не дублирует: повторный запуск только обновляет выдуманные данные и пароль тестовых учётных записей.

## Что дальше

Когда все пять пунктов сделаны, пройдите сценарий приёмки `docs/acceptance/001-core.md`.
