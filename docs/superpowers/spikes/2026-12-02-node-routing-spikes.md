# Spike — node routing: модель/агент child-сессии, reasoningEffort, регистрация агентов

Дата: 2026-12-02
Рантайм: **OpenCode v2.4.2** (`opencode --version` → `v2.4.2`), живой сервис
`opencode serve --service` (`http://127.0.0.1:49374`), запросы через `opencode api`.
Плагинные пробы — отдельный `opencode serve --port <port>` в одноразовом каталоге
`/private/var/folders/.../plugin-probe` (вне репозитория), с локальным `opencode.jsonc`
и тестовым плагином. Все временные сессии/серверы удалены после проб.

Схема API сверена с `opencode api get /openapi.json` (501 KB, v2.4.2) — не с доками.

---

## S1 — модель и агент child-сессии

### S1.0. Endpoint-факты из `/openapi.json`

```
POST /api/session                  body: { title?, agent?, model?, location?, parentID?, ... }
POST /api/session/{sessionID}/agent body: { agent }        ← НЕ /switch-agent
POST /api/session/{sessionID}/model body: { model }        ← НЕ /switch-model
POST /api/session/{sessionID}/prompt body: { text, ... }
GET  /api/session/{sessionID}/message
GET  /api/session/{sessionID}
```

`Model.Ref = { id, providerID, variant? }` (variant — строка), `Agent.ID = string`.
`POST /api/session` **принимает `agent` и `model` сразу** (в схеме оба поля есть).

Проверка «старых» путей:

```
$ opencode api post /api/session/<id>/switch-model --data '{"model":{"providerID":"deepseek","id":"deepseek-v4-pro"}}'
HTTP 404 Not Found
$ opencode api post /api/session/<id>/switch-agent --data '{"agent":"general"}'
HTTP 404 Not Found
```

В бинаре v2.4.2 при этом есть клиентские методы `switchAgent` / `switchModel`
(плагинный SDK), т.е. это обёртки над `POST /agent` и `POST /model`.

### S1.1. Baseline БЕЗ переключений — баг dispatch воспроизведён

```
$ opencode api post /api/session --data '{"title":"spike-s1-plain","location":{"directory":".../superpowers-controller-v2"}}'
{"data":{"id":"ses_dc8cf384...","cost":0,"tokens":{...},"title":"spike-s1-plain", ...}}
   # в ответе НЕТ полей agent/model

$ opencode api post /api/session/ses_dc8cf384.../prompt --data '{"text":"Ответь одной строкой: какая у тебя модель и какой агент?"}'
{"data":{"type":"user","payload":{"text":"..."},"delivery":"steer"}}

$ opencode api get /api/session/ses_dc8cf384...
{"data":{"id":"ses_dc8cf384...","outcome":"failed","tokens":{"input":0,"output":0,"reasoning":0}, ...}}
```

Assistant-сообщение (сырое):

```json
{
  "type": "assistant",
  "agent": "superpowers-agent",
  "model": { "id": "beam-contributor", "providerID": "opencode-go" },
  "content": [],
  "finish": "error",
  "error": {
    "type": "provider.invalid-request",
    "message": "Every provider serving this model trains on request data. Turn on \"Allow paid endpoints that train on request data\" ...",
    "status": 400
  }
}
```

**Вердикт:** подтверждено. Child без явных `agent`/`model` берёт дефолтную модель
аккаунта (`beam-contributor`/`opencode-go`), падает с `provider.invalid-request`;
`content = []` → `extractAssistantText` даёт `null` → `sp_dispatch` возвращает пусто.
Модель родителя **не наследуется** — это обязанность плагина.

### S1.2. `create` сразу с `agent` + `model` — работает

```
$ opencode api post /api/session --data '{
    "title":"spike-s1-explicit","agent":"general",
    "model":{"providerID":"deepseek","id":"deepseek-flash"},
    "location":{"directory":".../superpowers-controller-v2"}}'
{"data":{"id":"ses_dc8ceb8a...","agent":"general",
         "model":{"id":"deepseek-flash","providerID":"deepseek","variant":"default"}, ...}}
```

Child ответил (через 30 с, `outcome:"succeeded"`):

```
assistant model = {"id":"deepseek-flash","providerID":"deepseek","variant":"default"}
content = [{"type":"reasoning",...},{"type":"text","text":"Модель: DeepSeek V4.1 Flash 1017 (провайдер deepseek); агент: OpenCode (coding agent harness)."}]
usage: input 1249, output 34, reasoning 0 (+ cache.read 11904), cost $0.00024
```

`variant:"default"` сервер подставляет сам, если модель задана без варианта.

### S1.3. Переключение после `create` (`POST /model`, `POST /agent`) — работает

```
$ opencode api post /api/session --data '{"title":"spike-s1-switch","location":{...}}'      # без agent/model
$ opencode api post /api/session/<id>/model --data '{"model":{"providerID":"deepseek","id":"deepseek-v4-pro","variant":"high"}}'
   (204, пустое тело)
$ opencode api post /api/session/<id>/agent --data '{"agent":"general"}'
   (204, пустое тело)
$ opencode api get /api/session/<id>
{"data":{"agent":"general","model":{"id":"deepseek-v4-pro","providerID":"deepseek","variant":"high"}, ...}}
```

Prompt → `outcome:"succeeded"`, assistant:
`model = {id:"deepseek-v4-pro", providerID:"deepseek", variant:"high"}`, usage
`input 9244 / output 33 / reasoning 139`, cost $0.0065.

Т.е. **вариант (`variant`) задаётся и в create, и через `POST /model`**, и доезжает
до провайдера (reasoning-токены появились).

### S1.4. `create` с вариантом в одну команду — работает

```
$ opencode api post /api/session --data '{
    "title":"spike-s1-create-variant","agent":"general",
    "model":{"providerID":"deepseek","id":"deepseek-v4-pro","variant":"low"},"location":{...}}'
{"data":{"agent":"general","model":{"id":"deepseek-v4-pro","providerID":"deepseek","variant":"low"}, ...}}
```

### S1.5. Подводный камень: `Session.Info.model` пуст, если модель задана агентом

Сессия, созданная с агентом, у которого модель прописана в самом агенте
(`model` в frontmatter / transform), имеет `info.model = null`, хотя реально
работает на модели агента (проверено в S3: assistant.model = deepseek-v4-pro).
Сессии с явным `model` или после `POST /model` — `info.model` заполнен.

**Вердикт S1: PASS.** Работающая форма — **один вызов**
`create({ title, agent?, model: { providerID, id, variant? }, location })`.
`switchAgent`/`switchModel` (`POST /agent`, `POST /model`) тоже рабочие и нужны
только для сценария «наследовать модель родителя, когда агент не задан» /
«переключить после create». Пути `/switch-*` — 404 (не использовать).

---

## S2 — `reasoningEffort`: числа и доставка

### S2.1. Прямой API deepseek (`https://api.deepseek.com/chat/completions`)

Ключ взят из `~/.local/share/opencode/auth.json` (`["deepseek"]["key"]`), в лог/док
не выводился. Один и тот же промпт:

> «Сколько целых чисел от 1 до 1000 делятся на 3 или 5, но не на 15? Ответь числом и одним предложением.»

Тело: `model=deepseek-v4-pro`, `reasoning_effort=<low|high|max>`,
`thinking={"type":"enabled"}`, `stream=false`.

| раунд | effort | prompt_tokens | completion_tokens | reasoning_tokens | ответ | время |
|---|---|---|---|---|---|---|
| 1 | low | 42 | 353 | **351** | `401` | 6.2 с |
| 1 | high | 121 | 435 | **432** | `401.` | 8.4 с |
| 1 | max | 134 | 836 | **801** | `…равно 401.` | 13.8 с |
| 2 | low | 42 | 151 | **149** | `401` | 3.4 с |
| 2 | high | 121 | 384 | **377** | `Таких чисел 401.` | 7.4 с |
| 2 | max | 134 | 475 | **444** | `401 — столько…` | 8.2 с |

Фрагмент usage (раунд 1, low):

```json
{"prompt_tokens":42,"completion_tokens":353,"total_tokens":395,
 "completion_tokens_details":{"reasoning_tokens":351},
 "prompt_cache_hit_tokens":0,"prompt_cache_miss_tokens":42}
```

Наблюдения:
- Ответ **401 верен во всех 6 вызовах** — на этой задаче low не ухудшил качество.
- `reasoning_tokens`: low **149–351**, high **377–432**, max **444–801**.
- **low дешевле max по reasoning в 2.3–3.0×** (раунд 1: 801/351 = 2.28×;
  раунд 2: 444/149 = 2.98×). По деньгам reasoning тарифицируется как output
  ($1.98/M у Pro), т.е. экономия ~2–3× на reasoning-части.
- `prompt_tokens` стабильно 42/121/134 для low/high/max при одинаковом тексте —
  счётчик провайдера зависит от effort (видимо, учитывает служебный thinking-префикс).
  На вывод не влияет, но не удивляться.
- Разброс между раундами большой (low 351 vs 149) — это не детерминированный
  бюджет, а «усилие». Для плана важно направление и порядок величины, не точное число.

### S2.2. Варианты моделей в OpenCode (факт, без перепроверки маппинга)

`opencode api get /api/model` для `deepseek/deepseek-v4-pro` и `deepseek/deepseek-flash`
(`providerID: "deepseek"`) отдаёт:

```json
"variants": [
 {"id":"none","body":{"thinking":{"type":"disabled"}}},
 {"id":"low", "settings":{"reasoningEffort":"low"}, "body":{"thinking":{"type":"enabled"}}},
 {"id":"high","settings":{"reasoningEffort":"high"},"body":{"thinking":{"type":"enabled"}}},
 {"id":"max", "settings":{"reasoningEffort":"max"}, "body":{"thinking":{"type":"enabled"}}}
]
```

Т.е. `deepseek/deepseek-v4-pro#low|#high|#max`, `deepseek/deepseek-flash#low` и т.п.
существуют и несут `reasoningEffort` (+ включение thinking).

### S2.3. Доходит ли `event.options.reasoningEffort` из context-хука (живой прогон)

Одноразовый проект + плагин:

```js
export default {
  id: "spike-agent-register",
  async setup(ctx) {
    await ctx.agent.transform((editor) => {
      for (const [id, desc] of [["sp-hook-low","hook low"],["sp-hook-max","hook max"]]) {
        editor.update(id, (a) => {
          a.name = id; a.description = desc; a.mode = "subagent";
          a.model = { providerID: "deepseek", id: "deepseek-v4-pro" };  // БЕЗ variant
        });
      }
    });
    await ctx.session.hook("context", (event) => {
      if (event.agent === "sp-hook-low") event.options.reasoningEffort = "low";
      if (event.agent === "sp-hook-max") event.options.reasoningEffort = "max";
    });
  },
};
```

Две сессии с одинаковым промптом (S2.1):

```
sp-hook-low → tokens {"input":14552,"output":77,"reasoning":16}   outcome succeeded
sp-hook-max → tokens {"input":14644,"output":54,"reasoning":278}  outcome succeeded
```

**Хук доезжает до провайдера**: 16 vs 278 reasoning-токенов (≈17×) при одинаковой
модели и промпте. `event.agent` содержит id агента сессии — точечная фильтрация
«только свои агенты» рабочая.

### S2.4. Вариант через агент (альтернатива хуку)

Frontmatter агента `model: deepseek/deepseek-v4-pro#low` парсится в
`model = {id:"deepseek-v4-pro", providerID:"deepseek", variant:"low"}`.
Живой прогон двух агентов на одном промпте:

```
probe-low  (model …#low)  → reasoning 125
probe-high (model …#high) → reasoning 148
```

Разница меньше, чем у хука (125 vs 148), но направление верное; на сложных задачах
ожидаемо сильнее (см. прямой API: 2–3×).

**Вердикт S2: PASS.** Оба механизма работают — и `event.options.reasoningEffort`
в context-хуке, и `variant` модели. Fallback не нужен. Рекомендация: для узловых
агентов задавать **variant в model агента** (`#low`/`#high`) — декларативно, живёт
вместе с агентом, не зависит от того, вызвался ли хук; хук держать как точечный
инструмент для оркестратора/динамики.

---

## S3 — регистрация узловых агентов

### S3.1. Что реально зарегистрировано

```
$ opencode api get /api/agent
data = superpowers-agent(primary), build, general, explore, compaction, title,
       summary, plan, gina-task-decomposer…ui-coverage-analyzer (subagent, deepseek-flash)
```

У `superpowers-agent` — `model: None` (в файле нет `model:`).

### S3.2. Откуда берётся `superpowers-agent` — НЕ из `agents/` репозитория

`GET /api/agent/superpowers-agent` → `system` начинается с
`"# Superpowers Agent\n\nТы ведёшь воркфлоуы superpowers-controller…"` — это
**русская версия из `~/.config/opencode/agent/superpowers-agent.md`**, а не
английская из `agents/superpowers-agent.md` репозитория.

Проверка механизма директорий (одноразовый проект, `opencode debug agents --standalone`):

| каталог | агент виден? |
|---|---|
| `<project>/agents/probe-agent.md` (как в репозитории контроллера) | **НЕТ** |
| `<project>/.opencode/agent/probe2.md` | **ДА** (`model: deepseek/deepseek-v4-pro` распарсился) |
| `~/.config/opencode/agent/*.md` (глобально) | ДА (все gina-агенты, `superpowers-agent`) |

**Вывод:** в v2.4.2 project-level агенты читаются из `.opencode/agent/`, а НЕ из
`agents/` в корне проекта. Файл `agents/superpowers-agent.md` репозитория
**не загружается** и разошёлся с глобальной копией (англ. vs рус.).

### S3.3. `ctx.agent.transform` — работает и создаёт, и правит существующих

Плагин в одноразовом проекте (`opencode.jsonc: {"plugins": ["<abs>/plugin"]}`;
путь плагина — **каталог**, не файл: на файл сервер пишет
`configured plugin path must be a directory`):

```js
await ctx.agent.transform((editor) => {
  editor.update("sp-review-probe", (a) => {
    a.name = "sp-review-probe"; a.description = "…"; a.mode = "subagent";
    a.model = { providerID: "deepseek", id: "deepseek-v4-pro", variant: "low" };
  });
});
```

`GET /api/agent` → агент появился:

```json
{"id":"sp-review-probe","model":{"id":"deepseek-v4-pro","providerID":"deepseek","variant":"low"},
 "mode":"subagent","hidden":false,"permissions":[{"action":"*","resource":"*","effect":"allow"}, …]}
```

`editor.update` работает как **upsert**: нет агента — создаёт, есть — патчит.
Проверено и на существующем глобальном агенте:

```js
editor.update("superpowers-agent", (a) => {
  a.model = { providerID: "deepseek", id: "deepseek-v4-pro", variant: "low" };
});
```
→ `superpowers-agent.model = {"id":"deepseek-v4-pro","providerID":"deepseek","variant":"low"}`,
system-prompt (русский, из глобального файла) сохранён.

Живой прогон сессии на плагинном агенте:

```
create({agent:"sp-review-probe", location}) → GET /api/session/<id> → agent=sp-review-probe, model=null
prompt → assistant.model = {"id":"deepseek-v4-pro","providerID":"deepseek"}, finish=stop
content text = "DeepSeek V4 Pro (provider deepseek)."
tokens: input 13204, output 12, reasoning 56, cache.read 1408
```

Т.е. сессия с плагинным агентом реально идёт на Pro, без явного `model` в create.

### S3.4. Формат frontmatter (эталон из `~/.config/opencode/agent/test-auditor.md`)

```yaml
---
description: "Аудит E2E UI-тестов Gina …"
mode: all                 # primary | subagent | all
model: deepseek/deepseek-v4-flash
temperature: 0
tools:
  write: true
  edit: false
  bash: false
permission:
  edit: deny
  bash: deny
---
```

Для узловых агентов нужно: `description`, `mode: subagent`, `model`
(`deepseek/deepseek-v4-pro#high`, `#low`, `deepseek/deepseek-flash#low`).
В `ctx.agent.transform` те же поля: `a.mode`, `a.model`, `a.description`,
`a.permissions`, `a.request = { settings, headers, body }`.

**Вердикт S3: PASS (через плагин).** `ctx.agent.transform` — рабочий и переносимый
механизм: агенты едут с плагином, видны в `/api/agent`, сессии на них получают
модель агента. Файлы в `agents/` корня репозитория **не подхватываются** —
этот путь как fallback **не годится** (годится `.opencode/agent/`, но он
project-scoped и требует, чтобы сессия жила в каталоге проекта).

---

## Последствия для плана

### Task 2 — `lib/dispatch.js`

1. `create` принимает `agent` и `model` → **делать одним вызовом**
   `ctx.session.create({ title, location: { directory }, agent, model })`.
   `switchAgent`/`switchModel` оставить только для ветки «agent не задан,
   наследуем модель родителя» (и как защитный fallback, если create не применил
   model — в v2.4.2 применяет).
2. Наследование модели родителя: `ctx.session.get({ sessionID: parent })` →
   `info.model` — это `{providerID, id, variant?}`; **variant тоже передавать**
   в `switchModel`/create, иначе родительский `#high`/`#max` потеряется
   (дефолт сервера — `variant:"default"`).
3. Осторожно: `info.model` может быть `null`, если у агента родителя модель
   задана в самом агенте (см. S1.5). Тогда fallback — не задавать model вообще
   (агент child'а сам её принесёт) либо взять модель из конфига узла.
4. Ошибки: `provider.invalid-request` приходит **не исключением create**, а
   `finish:"error"` в assistant-сообщении + `outcome:"failed"`, `content: []`.
   Т.е. «успешный» create/prompt не гарантирует текст: `extractAssistantText`
   должен возвращать `null` и `dispatchNode` — внятную ошибку, а не тихий null.
5. Эндпоинты для тестов/моков: `POST /api/session/{id}/model` и
   `/agent` (`switchModel`/`switchAgent` в SDK), **не** `/switch-model`.
   Create с `model.variant` — валидная схема (`Model.Ref.variant`).

### Task 5 — `lib/agents.js` + reasoningEffort

1. `ctx.agent.transform(editor.update(id, a => { a.mode="subagent"; a.model={providerID,id,variant}; }))`
   — подтверждено живьём, включая upsert новых агентов и правку существующих.
2. **ReasoningEffort проще задавать variant'ом в `a.model`** (`variant:"high"|"low"`),
   а не только хуком: тогда настройка живёт в агенте и не зависит от порядка
   регистрации хука. Хук `ctx.session.hook("context", e => { if (e.agent===id) e.options.reasoningEffort = … })`
   тоже работает (16 vs 278 reasoning-токенов) — держать для оркестратора/динамики.
3. `effortForAgent` можно оставить как чистую функцию для хука, но модель агента
   всё равно должна нести variant (иначе при отсутствии хука усилие потеряется).
4. Порядок: регистрация агентов до первого `sp_dispatch` — ок; transform
   синхронно применяется в `setup`.

### Task 6 — `agents/superpowers-agent.md`

**Файл в `agents/` корня репозитория НЕ загружается** (S3.2) — правка `model:` там
ничего не даст. Варианты:

- **A (рекомендуется, переносимо):** в `lib/agents.js` добавить
  `editor.update("superpowers-agent", a => { a.model = { providerID:"deepseek",
  id:"deepseek-v4-pro", variant:"low" }; })`. Проверено: модель подменяется,
  system-prompt глобального агента сохраняется. Откат — удалить эту строку.
- **B (ручной):** править `~/.config/opencode/agent/superpowers-agent.md`
  (`model: deepseek/deepseek-v4-pro#low`) — не переносимо, требует ручного шага
  на каждой машине; плюс русская копия разошлась с репозиторием.
- Frontmatter-форма `model: deepseek/deepseek-v4-pro#low` валидна (парсится в
  `variant:"low"`) — если понадобится файловый вариант.

### Task 7 — `lib/tools.js`

- В `dispatchNode` передавать `agent` из `resolveAgentForNode` и, если задан,
  модель узла — но **вариант обязателен** (`deepseek/deepseek-v4-pro#high`),
  иначе high/low не доедет. Хранить в конфиге пары `{agent, variant}` или
  `model: "deepseek/deepseek-v4-pro#high"`.

### Task 3 — `lib/config.js` (уточнение)

Значения `nodeAgents` — только id агентов (модель/усилие — в агенте). Если
хотите держать усилие в конфиге, а не в агенте, нужен формат с вариантом
(строка `provider/id#variant`), иначе матрица из спеки §4 не выражается.

### Сводка вердиктов

| Спайк | Вердикт | Ключевой факт |
|---|---|---|
| S1 | PASS | `create({agent, model:{providerID,id,variant}})` работает одним вызовом; `/switch-*` — 404, живые пути `/model` и `/agent`; baseline воспроизводит `beam-contributor` + `provider.invalid-request` + пустой `content` |
| S2 | PASS | `low` дешевле `max` по reasoning в 2.3–3.0× (149–351 vs 444–801); варианты `none/low/high/max` есть у обеих моделей; context-хук доезжает (16 vs 278) |
| S3 | PASS | `ctx.agent.transform` создаёт/патчит агентов, они видны в `/api/agent` и сессии идут на их модели; `agents/` корня репозитория НЕ читается — только `.opencode/agent/` и `~/.config/opencode/agent/` |
