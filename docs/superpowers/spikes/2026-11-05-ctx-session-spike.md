# Spike — примитивы `ctx.session.*` (verify-first)

Дата: 2026-11-05
Рантайм: OpenCode **v2.2.5** (обновлён с v2.2.0), живой сервис `opencode service`
(`http://127.0.0.1:49374`), через `opencode api`. Схема сверена с
`https://opencode.ai/v2/openapi.json` и документацией
`/v2/docs/build/plugins/server` (секция **Sessions**).

## Вопрос 1 — делит ли подсессия рабочий каталог?

**Да, но явно, а не по наследству.**

- `ctx.session.create({ location: { directory } })` принимает `location`
  (`Location.PublicRef = { directory: AbsolutePath }`). Подтверждено живым вызовом:
  `POST /api/session` с `location.directory` → `Session.Info.location.directory`
  возвращает ровно этот путь.
- Каталог **должен существовать** (реальная project-location): `prompt` в сессию с
  несуществующим каталогом падает с `LocationNotFoundError`. Перед `create`/`prompt`
  гарантировать существование каталога.
- Наследование каталога от плагина/родителя НЕ закладываем: `ctx.location.directory`
  — это каталог экземпляра плагина, а не каждой сессии. `dispatchNode` обязан
  передавать `location.directory` явно (берём из `context.directory` инструмента),
  иначе directory-keyed state и гейты по directory к субагенту не применятся.

## Вопрос 2 — возвращают ли `wait`/`context` результат?

**`wait` результат НЕ возвращает; `context` возвращает сообщения.**

- `ctx.session.prompt({ sessionID, text })` → `Session.Inbox.User` (принятое
  user-сообщение: `id`, `sessionID`, `type:"user"`, `payload.text`, `delivery`).
  Это НЕ ответ модели.
- `ctx.session.wait({ sessionID })` → **void** (HTTP `204 No Content`). Ждёт
  завершения хода, но результата не отдаёт. Допущение плана Task 7 («wait возвращает
  результат») **неверно**.
- `ctx.session.context({ sessionID })` → список сообщений (HTTP: `{data: Message[]}`;
  клиент плагина: `readonly SessionMessageInfo[]`). Текст ответа — у последнего
  сообщения `type:"assistant"` в `content[]`, части `type:"text"` → `.text`
  (части `type:"reasoning"` отбрасываем).
- `ctx.session.remove({ sessionID })` → void; удаляет сессию и рекурсивно дочерние.

## Подтверждённая форма результата модели (живой ход)

```
assistant.content = [
  { "type": "reasoning", "text": "…", "native": { "reasoningField": "reasoning_content" } },
  { "type": "text", "text": "OK" }
]
```

## Итоговая механика `dispatchNode`

```
create({ location: { directory }, title, parentID? })
  → prompt({ sessionID, text: task })
  → wait({ sessionID })          // блокируемся, результата нет
  → context({ sessionID })       // извлечь последний assistant text
  → remove({ sessionID })        // cleanup (в finally)
```

Защитно обрабатывать обе формы `context` (массив или `{data:[…]}`) — на случай
разницы между клиентом плагина и HTTP-обёрткой.
