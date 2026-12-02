# Implementation Plan — node routing + dispatch cap/board (2026-12-02)

> **For agentic workers:** используй subagent-driven-development: задачи независимые по файлам, порядок — по зависимостям ниже. Галочки `- [ ]` для трекинга.

**Goal:** Починить `sp_dispatch` (child-сессии без модели), ввести узловых агентов
(Pro/high для суждений, Pro/low и flash/low для механики), cap на возврат dispatch с
сохранением полного отчёта на диск, компактную борду, reasoning low у оркестратора.

**Spec:** `docs/superpowers/specs/2026-12-02-node-routing-and-dispatch-cap-design.md`

## Global Constraints

- OpenCode **v2.4.2**; плагин ESM без билд-степа; тесты `node --test` (репо).
- SDK-факты (проверены по докам v2.4.2): `ctx.session.switchAgent({sessionID, agent})`,
  `ctx.session.switchModel({sessionID, model: {providerID, id}})`,
  `ctx.session.get({sessionID})` → `Session.Info.model`,
  `ctx.session.hook("context", event => { event.options.reasoningEffort = ...; event.agent })`,
  `ctx.agent.transform(editor.update(id, a => {...}))`.
- Известный баг (root cause подтверждён): create без model → child берёт дефолтную
  модель (beam-contributor/opencode-go), заблокированную privacy-политикой орги →
  `sp_dispatch` возвращает null. Наследование модели родителя — обязанность плагина.
- Дефолты безопасны: узлы без маппинга и вызовы без agent → модель родителя (не дефолт OpenCode).
- Гейты (lib/gates.js) НЕ меняем. `.superpowers/` в .gitignore (отчёты живут там).
- Держать совместимость с superpowers-gate и obra/superpowers: context-хук добавляем
  только точечно, не перетирая их вклад в `event.system`/options.

## Review Focus (на что ловить регрессии)

1. **Dispatch без agent/model должен работать** (наследование модели родителя) — тест.
2. **Evidence не теряется**: файл отчёта пишется ДО урезания; маркер содержит путь — тест.
3. **verify/review гейты не тронуты**: gates.test.js зелёный без изменений.
4. **switchAgent до регистрации агентов** — порядок в setup (agents.js до использования).
5. **context-хук не влияет на чужие сессии/агентов** (только sp-* + superpowers-agent) — тест чистой функции маппинга.

---

## Task 1 — Спайки S1–S3 (пробы, без постоянного кода)

**Files:** `docs/superpowers/spikes/2026-12-02-node-routing-spikes.md` (только документ)

- [ ] S1: через `opencode api` создать child, `switchAgent`/`switchModel` (или
  `create({agent})` — проверить оба), prompt «какая у тебя модель?», `context`.
  Критерий: session.model = ожидаемая, ответ модели совпадает.
- [ ] S2: сравнить reasoning_tokens для `reasoningEffort: low|high|max` на одном
  промпте (прямой запрос к deepseek API с ключом из `~/.local/share/opencode/auth.json`),
  затем проверить, доезжает ли `event.options.reasoningEffort` из context-хука до провайдера.
  Критерий: low < max по reasoning_tokens; хук-вариант работает (иначе fallback: variants).
- [ ] S3: `ctx.agent.transform(editor.update("sp-review", ...))` в тестовом плагине:
  агент виден (`ctx.agent.get`), switchAgent даёт его модель. Критерий: виден и работает.

Каждый результат — вывод и вердикт в файле спайка; план правок Tasks 2–6 фиксируется там же.

## Task 2 — `lib/dispatch.js`: починка + agent/model + cap

**Files:** `lib/dispatch.js`, `test/dispatch.test.js`

- [ ] `dispatchNode(ctx, directory, task, { title, agent, model })`:
  create (в try) → switchAgent (если задан) → switchModel (задан, иначе модель родителя
  через `ctx.session.get`) → prompt → wait → context → extractAssistantText → finally remove.
- [ ] `applyCap(result, { workflow, node, maxChars })` — чистая функция: при превышении
  пишет `.superpowers/reports/<workflow>/<node>-<ts>.md` (node fs, синхронно), возвращает
  урезанный текст с маркером `[truncated; full report: <path>]`; иначе как есть.
- [ ] TDD: тесты на вызовы create/switch* (mock session), наследование модели,
  cap с записью файла (временный каталог), короткий результат без файла,
  удаление сессии при ошибке create.

## Task 3 — `lib/config.js`: nodeAgents

**Files:** `lib/config.js`, `test/config.test.js`

- [ ] `DEFAULT_CONFIG.nodeAgents` — маппинг из спеки (reproduce/fix/verify/review/finish,
  spec/plan/implement, test/evidence/deliver).
- [ ] `normalizeConfig` валидирует значения (строки); `resolveAgentForNode(config, workflow, node)` — чистая функция.
- [ ] TDD: дефолты, оверрайды, неизвестный узел → undefined, невалидные значения отбрасываются.

## Task 4 — `lib/board.js`: компактная борда

**Files:** `lib/board.js`, `test/board.test.js`

- [ ] Evidence-секция: одна строка на узел (ключевое поле, ≤160 симв.) + путь к отчёту
  при наличии; полный pretty-JSON больше не рендерится.
- [ ] TDD: длинный evidence ужимается; путь к файлу отображается; пустой evidence — без слома.

## Task 5 — `lib/agents.js` + хуки: узловые агенты и reasoningEffort

**Files:** `lib/agents.js`, `index.js`, `test/agents.test.js`

- [ ] `registerNodeAgents(ctx)`: ctx.agent.transform → sp-review/sp-impl (Pro), sp-repro (Pro),
  sp-mech (flash), mode subagent, model по матрице.
- [ ] `effortForAgent(agentID)` — чистая функция (sp-review/sp-impl→"high",
  sp-repro/sp-mech→"low", superpowers-agent→"low", иначе undefined).
- [ ] `registerEffortHook(ctx)`: ctx.session.hook("context", e => { const v = effortForAgent(e.agent);
  if (v) e.options.reasoningEffort = v; }) — ТОЛЬКО для своих агентов; чужие не трогаем.
  (Если S2 покажет, что хук не доезжает — fallback: variants в конфиге; отметить в спайке.)
- [ ] Вызовы из `setup` в index.js (agents ДО хуков/тулов).
- [ ] TDD: effortForAgent для всех случаев.

## Task 6 — Оркестратор: `agents/superpowers-agent.md`

**Files:** `agents/superpowers-agent.md`

- [ ] Добавить `model: deepseek/deepseek-v4-pro#low` (вариант с reasoningEffort low —
  точную форму варианта зафиксировать из S2). Если варианты не работают — хук из Task 5
  уже покрывает `superpowers-agent`; тогда frontmatter не менять (отметить в спайке).
- [ ] Откат задокументирован: удалить строку model.

## Task 7 — Wiring: `lib/tools.js`

**Files:** `lib/tools.js`, `test/tools.test.js`

- [ ] `sp_dispatch`: читать state → `resolveAgentForNode` для текущего узла → передавать
  agent/model в dispatchNode; пробрать `maxChars` из input.
- [ ] `sp_status`/`sp_board` — без изменений (рендер уже компактный после Task 4).
- [ ] TDD: вызов dispatch с маппингом и без (mock state).

## Task 8 — Интеграционный smoke + замер

**Files:** только документация (`docs/superpowers/handoff-2026-12-02.md`)

- [ ] `node --test` — полный прогон зелёный.
- [ ] Smoke: `sp_start bugfix` в тестовой директории → reproduce уходит на sp-repro,
  verify/review — sp-review, finish — sp-mech; `sp_dispatch` возвращает текст (не null);
  отчёт появляется в `.superpowers/reports/`.
- [ ] Замер: сравнить reasoning/output токены оркестратора до (baseline: Pro#max,
  текущая сессия: reasoning 29.8k / output 15.8k) и после (low) на сопоставимом воркфлоу;
  зафиксировать в handoff.
- [ ] Handoff: что сделано, как откатить каждый кусок, результаты спайков и замеров.
