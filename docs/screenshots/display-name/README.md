# `@DisplayName` в отчёте

Скриншоты сняты 22.12.2026 с отчёта `DisplayName demo` (workspace `displayname-demo`,
period `61`, report `111`). Данные получены из демо-проекта
`C:\Users\PC\Documents\ReporterSdk\examples\display-name-demo`: 8 тестов в трёх
классах, `@DisplayName` на классе и методах, один метод без аннотации.

| Файл | Что показывает |
| --- | --- |
| `01-overview.png` | «Обзор» — `name1`, `name2`, fallback `story` и другие заголовки |
| `02-categories.png` | «Категории» — ошибки и заголовки тестов |
| `03-suites.png` | «Наборы» — displayName тест-классов `name`, `Оформление заказа`, `Авторизация пользователя` |
| `04-behaviors.png` | «Поведение» — эпик → feature → story → заголовки тестов |
| `05-packages.png` | «Пакеты» — пакет → тест-класс (displayName) → тесты |
| `06-packages-sort-name-desc.png` | «Пакеты» после сортировки по имени по убыванию |
| `07-packages-selected.png` | Выбран тест `name1`: в шапке `name1`, в метаданных `Класс: name` |
| `08-classic-table.png` | Классическая таблица отчёта с `displayName` |

В демо-проекте два теста намеренно падают и один пропущен, чтобы в «Категориях» и
счётчиках статусов были видны все варианты; необязательный `@DisplayName` проверяется
методом `TestClass#test3`.
