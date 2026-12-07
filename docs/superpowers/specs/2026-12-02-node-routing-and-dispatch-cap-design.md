# Spec — узловая маршрутизация моделей + cap dispatch/борды (токеномика без потери качества)

Дата: 2026-12-02
Статус: одобрено владельцем в чате (bounded-дизайн), реализация — feature-воркфлоу.

## 1. Контекст и проблема

Контроллер `superpowers-controller-v2` гоняет все 17 узлов трёх воркфлоу через
child-сессии без указания модели: `ctx.session.create({ title, location })` →
child получает **дефолтную модель сессии OpenCode** (на стенде владельца это
`beam-contributor`/opencode-go, заблокированная privacy-политикой организации),
а не модель родителя. Фактически `sp_dispatch` сегодня **сломан**: child падает
с `provider.invalid-request` («Allow paid endpoints that train on request data»),
финального текста нет, инструмент возвращает пусто.

Даже без этого бага все узлы работают на одной модели (deepseek-v4-pro, variant
`max`), а оркестратор перечитывает «стены текста»: `sp_dispatch` возвращает весь
финальный текст узла без cap, борда инжектит pretty-printed JSON всего evidence
на каждый `sp_status`. Аудит (docs/research/rtk-tokenomics-eval.md) показал:
~78 % стоимости воркфлоу на Pro — это output/reasoning; фикс-оверхед ~7.7k
токенов на dispatch-сессию; input-miss в 30 раз дороже cache-hit.

## 2. Цели

1. Починить `sp_dispatch` (передача явной модели/агента в child-сессию).
2. Маршрутизировать узлы по моделям/усилиям: механические — дёшево, суждения — на Pro high.
3. Урезать контекст оркестратора (cap + компактная борда) **без потери evidence** (полный текст на диске).
4. Понизить reasoning оркестратора до `low` (он сегодня на `max`).

## 3. Не-цели

RTK; дедуп каталога скиллов; перенос `superpowers-gate.md` в скилл; REMINDER
плагина; off-peak-планирование; compaction-настройки. Глобальный конфиг
`opencode.jsonc` не меняем (кроме явно оговорённого п.4 — нет, см. 6.4).

## 4. Матрица узлов (одобрена владельцем)

| Агент | Модель / reasoning | Узлы |
|---|---|---|
| `sp-review` | deepseek-v4-pro / **high** | verify, review |
| `sp-impl` | deepseek-v4-pro / **high** | fix, implement, spec, plan |
| `sp-repro` | deepseek-v4-pro / **low** | reproduce |
| `sp-mech` | deepseek-v4.1-flash / **low** | qa-slice: test, evidence, deliver; finish (все воркфлоу) |

Узлы без маппинга → модель родителя (исправленная семантика наследования, см. 5.1).

## 5. Изменения в контроллере

### 5.1 `lib/dispatch.js` — починка + параметры

- `dispatchNode(ctx, directory, task, { title, agent, model })`:
  1. `create({ title, location: { directory } })`;
  2. если `agent` задан → `ctx.session.switchAgent({ sessionID, agent })`;
  3. иначе/плюс — модель: если `model` задан → `ctx.session.switchModel({ sessionID, model })`;
     если НЕ задана — прочитать модель родительской сессии
     (`ctx.session.get({ sessionID: <родитель> })` → `info.model`) и `switchModel` на неё
     (починка «наследования»; дефолт OpenCode брать нельзя);
  4. `prompt` → `wait` → `context` → `extractAssistantText`.
- `sp_dispatch` input-schema: `task` (required), `title?`, `agent?`, `model?` ({providerID,id}),
  `maxChars?` (число, дефолт 8000).
- **Cap:** если длина результата > `maxChars`:
  - полный текст пишется в `.superpowers/reports/<workflowId>/<node>-<timestamp>-<uuid>.md`
    (workflowId/node берутся из текущего state; `.superpowers/` уже в .gitignore);
    запись — эксклюзивным созданием (`O_EXCL`) с правами `0600` и защитой от
    симлинк-побега (симлинк-компоненты пути отчёта отклоняются).
  - возвращается ограниченная строка, где **маркер считается внутри `maxChars`**:
    первые `maxChars − <длина маркера>` символов + маркер
    `\n\n[truncated; full report: <path>]`. Если `maxChars` меньше самого маркера,
    возвращается простой усечённый префикс из `maxChars` символов (без маркера),
    чтобы никогда не превышать лимит.
  - Результат ≤ maxChars возвращается как есть.
  - Если запись отчёта не удалась (права / диск полон / симлинк), возвращается
    полный результат inline с префиксом `[report write failed; full result inline]`
    (данные не теряются, сбой не замалчивается).
- `create` и `switchModel` держать ВНУТРИ try (сейчас create вне try — при ошибке
  сессия не удаляется).

### 5.2 `lib/config.js` — маппинг узлов

```js
export const DEFAULT_CONFIG = {
  navigation: "board",
  nodeIsolation: { verify: "subagent", review: "subagent", parallel: true },
  nodeAgents: {
    // bugfix
    reproduce: "sp-repro", fix: "sp-impl", verify: "sp-review", review: "sp-review", finish: "sp-mech",
    // feature
    spec: "sp-impl", plan: "sp-impl", implement: "sp-impl",
    // qa-slice
    test: "sp-mech", evidence: "sp-mech", deliver: "sp-mech",
  },
};
```
`normalizeConfig` валидирует `nodeAgents` (значения — строки или отсутствуют).
`resolveAgentForNode(config, workflow, node)` — новая чистая функция (экспорт для тестов).
Хелпер: где взять node при `sp_dispatch` → из текущего state (`getState`), иначе без агента.

### 5.3 `lib/board.js` — компактный рендер

- Таблица узлов как сейчас.
- Evidence: одна строка на узел: `node: <вердикт/ключевое поле, до ~160 симв.>` +
  при наличии отчёта — путь к файлу. Полный pretty-JSON убрать.
- `sp_status`/`sp_board` используют один и тот же компактный рендер.

### 5.4 Регистрация узловых агентов

Предпочтительно — внутри плагина через `ctx.agent.transform`
(editor.update("sp-review", a => { a.mode="subagent"; a.model={providerID:"deepseek", id:"deepseek-v4-pro"}; ... })),
файл `lib/agents.js`, вызов из `index.js`. Это переносимо (агенты едут с плагином).
Fallback (если спайк 3 провалится): файлы в `agents/` репозитория (директория уже
обнаруживается) или `~/.config/opencode/agent/`.

### 5.5 Reasoning-усилия

Итог по спайку S2: усилия задаются **вариантами моделей** (в OpenCode у deepseek уже
есть variants `none/low/high/max`, несущие `reasoningEffort`): агенты пинются на
`deepseek/deepseek-v4-pro#high`/`#low`, `deepseek/deepseek-flash#low`. Context-хук
не нужен (спайк подтвердил, что он работает — 16 vs 278 reasoning-токенов на одном
промпте, — но варианты покрывают задачу без лишнего кода).

## 6. Оркестратор

`superpowers-agent` (оркестратор) переводится на `deepseek/deepseek-v4-pro#low`
(вариант с `options.reasoningEffort: "low"`). Известный компромисс, принятый
владельцем: это `default_agent`, поэтому новые обычные сессии тоже получат low;
откат — одна строка (убрать model-патч).

**Механизм (уточнено спайком S3.2):** OpenCode v2.4.2 **не читает** `agents/`
в корне проекта — project-агенты грузятся из `.opencode/agent/`, глобальные —
из `~/.config/opencode/agent/`. Поэтому понижение reasoning задаётся в плагине
transform-патчем в `lib/agents.js`:

```js
editor.update("superpowers-agent", (a) => {
  a.model = { providerID: "deepseek", id: "deepseek-v4-pro", variant: "low" };
});
```

Это upsert по **глобальной копии** агента: меняется только `model`,
`mode`/`system`/`description` глобального агента сохраняются нетронутыми.
Файл `agents/superpowers-agent.md` репозитория в рантайм не попадает и остаётся
зеркалом/документацией намерения. Откат — удалить этот патч из `lib/agents.js`
(ручная правка `~/.config/opencode/agent/superpowers-agent.md` — непереносимая
альтернатива, см. spike §6 вариант B). Если спайк 2 покажет, что варианты в
v2.4.2 не работают — применяем context-хук по `agent === "superpowers-agent"`.

## 7. Спайки (первые задачи implement-узла, каждый с критерием успеха)

1. **S1 — переключение модели child-сессии.** Живой прогон через API/плагин:
   create → switchAgent/switchModel → prompt «назови свою модель» → context.
   Успех: в ответе названа правильная модель, session.info.model корректна.
2. **S2 — reasoningEffort.** context-хук `event.options.reasoningEffort = "low"` vs
   variant `#low`: проверить, доходит ли параметр до deepseek (проверка по
   `reasoning_tokens`/usage двух пробных вызовов или логи провайдера).
   Успех: reasoning_tokens при low заметно ниже, чем при max, на одинаковом промпте.
3. **S3 — регистрация агентов из плагина.** `ctx.agent.transform` создаёт
   `sp-review` (mode subagent, model deepseek-v4-pro) → `ctx.agent.get` видит его;
   switchAgent на него даёт сессии модель Pro. Успех: агент виден и работает.

## 8. Тест-план (TDD)

- `dispatch.test.js`: agent/model передаются в create/switch*; наследование модели
  родителя при отсутствии явных; cap: длинный результат → файл `.superpowers/reports/...`
  записан, возврат урезан с маркером; короткий — без файла; ошибка create → сессия
  удаляется (finally).
- `config.test.js`: `nodeAgents` нормализация, `resolveAgentForNode`, дефолты.
- `board.test.js`: компактный рендер evidence (строка + путь, без полного JSON).
- `gates.test.js`, `state.test.js` и пр. — без изменений, должны остаться зелёными.
- Полный `node --test` зелёный.

## 9. Приёмка и замер

1. `node --test` — все тесты зелёные.
2. Smoke: `sp_start bugfix` в тестовом репо → reproduce ушёл на `sp-repro` (Pro/low),
   verify/review — на `sp-review` (Pro/high), finish — `sp-mech` (flash/low);
   `sp_dispatch` возвращает текст, а не null.
3. Baseline (уже снят частично): оркестратор сегодня Pro **variant max**;
   по `/api/session` видно reasoning-токены. После — reasoning заметно ниже.
4. Evidence нигде не потерян: файлы в `.superpowers/reports/` существуют.

## 10. Риски и откат

- Всё обратимо по частям: агенты — один файл `lib/agents.js`; cap — параметр
  `maxChars` (можно выставить большим или бесконечным); оркестратор — одна строка в
  `agents/superpowers-agent.md`.
- Гейты качества не трогаем: verify/review остаются свежими субагентами на Pro high.
- Если S2 не пройдёт — усилия не меняются, экономия меньше, качество не страдает.
