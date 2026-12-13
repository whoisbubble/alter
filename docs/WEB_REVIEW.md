## apps/web/app/layout.tsx

apps/web/app/layout.tsx:13 - включён viewport-fit=cover, масштабирование доступно.

## apps/web/app/globals.css

apps/web/app/globals.css:88 - виден фокус клавиатуры.
apps/web/app/globals.css:573 - нижняя навигация учитывает отступ у индикатора жестов.
apps/web/app/globals.css:818 - контент учитывает боковые вырезы.

## apps/web/app/research/page.tsx

apps/web/app/research/page.tsx:11 - на узком экране подпись логотипа почти соприкасалась со ссылкой. Исправлено переносом подписи под логотип и отступом между ссылками.

## apps/web/components/Trajectory.tsx

apps/web/components/Trajectory.tsx:199 - у точки есть доступное имя из даты и названия, выбранный год отмечен aria-pressed.
apps/web/components/Trajectory.tsx:216 - кнопка паузы меняет доступное имя при остановке анимации.

## apps/web/components/Trajectory.module.css

apps/web/components/Trajectory.module.css:220 - в режиме сокращённого движения частицы скрыты.
apps/web/components/Trajectory.module.css:309 - исправлено наложение 2035 года на подпись к кнопке при ширине 768.

## apps/web/components/QuickStart.tsx

apps/web/components/QuickStart.tsx:188 - у рассказа есть видимая подпись и лимит длины.
apps/web/components/QuickStart.tsx:232 - подтверждение возраста и согласие разделены.

## apps/web/components/Processing.tsx

apps/web/components/Processing.tsx:39 - Motion учитывает настройку сокращённого движения.
apps/web/components/Processing.tsx:141 - изменение стадии озвучивается через role=status.

## apps/web/components/ModelOverview.tsx

apps/web/components/ModelOverview.tsx:45 - добавлены клавиатура и кнопки в дополнение к свайпу.

## apps/web/components/CoverContext.tsx

apps/web/components/CoverContext.tsx:55 - выбор файла применяется после успешного декодирования. Исправлен повторный запрос оформления при замене фото.

## apps/web/components/Card.tsx

apps/web/components/Card.tsx:121 - пока файл проверяется, старое превью и скачивание недоступны.
apps/web/components/Card.tsx:287 - проверка системного диалога выбора файла на физическом телефоне остаётся открытой.
