// Local UI localization. Bind only Zametno-owned labels; project content,
// typed defect notes, machine codes, reviewed JSON and frames are never scanned.
const dictionary=new Map(Object.entries({
 'Меню Zametno':'Zametno menu','Язык':'Language','Показать подсказки':'Show tips',
 'Управление стендом':'Workspace controls','Режим работы':'Interaction mode','Курсор':'Pointer','Курсор (V) · Пробел — двигать холст':'Pointer (V) · Space — pan the canvas',
 'Выбрать элемент':'Select element','Выбрать элемент · Esc — выйти':'Select element · Esc to exit',
 'Обновление и синхронизация':'Refresh and sync','Обновить видимые экраны':'Refresh visible screens','Обновить':'Refresh',
 'Синхронизация':'Sync','Повторять действия на участвующих экранах, в том числе скрытых':'Repeat actions on participating screens, including hidden ones',
 'Проверка интерфейса':'Interface review','Замечания ·':'Findings ·','Дефекты ·':'Defects ·','Сохранённые дефекты':'Saved defects',
 'Выбранные экраны':'Selected screens','Вернуть размер':'Reset size','Сравнить':'Compare','Все экраны':'All screens',
 'Выберите элемент':'Select an element','Закреплено':'Pinned','Нажмите на элемент, чтобы закрепить. Esc — выход.':'Click an element to pin it. Esc to exit.',
 'Добавить дефект':'Add defect','Инструменты замера и передачи':'Measure and share','Сохранить замер до правок':'Save measurement before the fix','Сохранить замер':'Save measurement',
 'Передать агенту только текущий элемент':'Share only the current element with the agent','Передать элемент':'Share element',
 'Свойства и похожие элементы':'Properties and matching elements','Новый дефект':'New defect','Что исправить?':'What needs fixing?',
 'Например, цвет неактивной кнопки отличается на соседних экранах':'For example, the disabled button has a different color on nearby screen sizes',
 'Не включайте личные данные в описание.':'Do not include personal data in the description.',
 'Элемент изменился. Скопируйте описание, затем выберите элемент заново.':'The element changed. Copy your description, then select the element again.',
 'Данные для агента':'Data for the agent','Отмена':'Cancel','Сохранить':'Save','Закрыть список':'Close list','Пока нет дефектов':'No defects yet',
 'Закрепите элемент на холсте и добавьте дефект.':'Pin an element on the canvas and add a defect.',
 'Агент получит описания, схемы, размеры и стили. Без текста страниц, снимков и значений полей.':'The agent will receive descriptions, diagrams, dimensions and styles. Page text, screenshots and field values are not included.',
 'Разрешить передачу':'Allow sharing','Отозвать доступ':'Revoke access','Скопировать запрос':'Copy request',
 'Одно чтение каждого дефекта · 2 минуты':'One read per defect · 2 minutes','Запрос для агента':'Request for the agent',
 'При обновлении список очистится':'Refreshing will clear this list','Измерения до и после':'Before and after measurements',
 'Сбросить сравнение':'Reset comparison','Передать элемент агенту?':'Share this element with the agent?',
 'Это данные только текущего элемента, без сохранённых дефектов. Агент получит схемы, размеры и стили. Тексты страницы, адреса, значения полей и исходные снимки не передаются.':'Only the current element is shared, not saved defects. The agent will receive diagrams, dimensions and styles. Page text, URLs, field values and original screenshots are not included.',
 'Профиль, позиционный селектор, геометрия, стили, совпадения и правила диагностики, последние действия без значений.':'Screen profile, positional selector, geometry, styles, matches, diagnostic rules and recent actions without values.',
 'Доступ на одно чтение действует две минуты после выбора. Если страница изменится, доступ отменится.':'One read is allowed for two minutes after selection. Changing the page revokes access.',
 'Холст':'Canvas','Живые экраны':'Live screens','Экраны и диагностика':'Screens and diagnostics','Экраны':'Screens','Добавить экран':'Add screen','Добавить':'Add',
 'Список экранов':'Screen list','Фильтр экранов':'Filter screens','Все':'All','Телефоны':'Phones','Планшеты':'Tablets','Веб':'Web','Телефон':'Phone','Планшет':'Tablet',
 'Сценарии':'Scenarios','Запуск сценария обновит все экраны и приостановит синхронизацию.':'Running a scenario will reload all screens and pause sync.',
 'Замечания вёрстки':'Layout findings','Вернуться к экранам':'Back to screens','Масштаб':'Zoom',
 'Увеличить или уменьшить холст, не меняя размеры экранов':'Zoom the canvas without changing screen dimensions',
 'Уменьшить':'Zoom out','Увеличить':'Zoom in','Вписать':'Fit','Синхронизировать экраны?':'Sync screens?',
 'Действия повторятся на участвующих экранах, даже скрытых. Они могут изменить данные в приложении. Используйте тестовые данные.':'Actions will repeat on participating screens, including hidden ones. They may change app data. Use test data.',
 'Дополнительно':'Advanced','Повторять отправку форм без перехода':'Repeat form submissions without navigation',
 'Только для тестовых форм без записи данных: каждый экран может отправить запрос.':'Only for test forms that do not save data: each screen may send a request.',
 'Обычные формы отправляются один раз.':'Regular forms are submitted only once.','Синхронизировать':'Sync','Экран для сравнения':'Screen to compare',
 'Прокрутка':'Scroll','Выровнять прокрутку':'Match scroll position','Страница':'Page','Открыть ту же страницу':'Open the same page',
 'Вручную':'Manual','Окна, формы и выбранные даты восстанавливайте вручную. Прошлые действия не повторятся.':'Restore dialogs, forms and selected dates manually. Previous actions will not be replayed.',
 'Закрыть':'Close','Устройство':'Device','Свой размер':'Custom size','Ширина, px':'Width, px','Высота, px':'Height, px',
 'Новый экран откроется на той же странице. Введённые в формы данные могут отличаться.':'The new screen will open the same page. Form values may differ.',
 'Не удалось сохранить. Повторить':'Could not save. Try again','Сохраняем расположение…':'Saving layout…','Расположение сохранено':'Layout saved','Не удалось сохранить расположение':'Could not save layout',
 'Ждём ответ от экрана':'Waiting for the screen','Состояние экрана отличается':'Screen state differs','Не удалось найти нужный элемент':'Could not find the matching element',
 'На экране открыта другая страница':'A different page is open','На экране открыто другое окно':'A different dialog is open','На экране открыта другая форма':'A different form is open',
 'Не удалось найти кнопку формы':'Could not find the form button','Пока экран загружался, содержимое поля изменилось':'The field changed while the screen was loading',
 'Поле уже заполнено или недоступно':'The field is already filled or unavailable','Поле недоступно':'The field is unavailable','Нужный элемент перекрыт':'The matching element is covered',
 'Страница изменилась во время действия':'The page changed during the action','Экран не ответил вовремя':'The screen did not respond in time','Не удалось проверить результат':'Could not verify the result',
 'Не удалось открыть страницу':'Could not open the page','Не удалось подтвердить ввод':'Could not verify input','Не удалось выполнить действие':'Could not perform the action',
 'Не удалось повторить действие':'Could not repeat the action','Только вручную':'Manual only','Открываем страницу…':'Opening page…','Проверяем результат…':'Checking result…',
 'форма отправлена с одного экрана':'form submitted on one screen','результат ещё не подтверждён':'result not yet verified','Состояние экранов':'Screen status','Видимые экраны':'Visible screens',
 'Вернуть в синхронизацию':'Rejoin sync','Восстановить синхронизацию':'Restore sync','Снять выделение':'Clear selection','Вернуться на холст (Esc)':'Back to canvas (Esc)',
 'Снять выделение (Esc)':'Clear selection (Esc)','Выберите два экрана с Shift':'Select two screens with Shift','Вернуть исходный размер экрана':'Reset to original screen size',
 'Скрыть список экранов':'Hide screen list','Показать список экранов':'Show screen list','Синхронизация экрана':'Screen sync',
 'Выберите экран':'Select a screen','Проверять этот экран вручную':'Review this screen manually','Выберите экран для сравнения.':'Select a screen to compare.',
 'Сначала включите синхронизацию в панели инструментов.':'Turn on sync in the toolbar first.','Дождитесь окончания сценария.':'Wait for the scenario to finish.',
 'Верните этот экран в синхронизацию, чтобы выровнять его.':'Rejoin sync to align this screen.','Дождитесь завершения текущего действия.':'Wait for the current action to finish.',
 'Дождитесь загрузки обоих экранов.':'Wait for both screens to load.','Экраны должны быть на одной доступной странице.':'Both screens must be on the same accessible page.',
 'Прокрутка уже совпадает.':'Scroll positions already match.','Откроется страница выбранного экрана. Несохранённые изменения могут пропасть.':'The selected screen’s page will open. Unsaved changes may be lost.',
 'Сначала выберите экран.':'Select a screen first.','Оба экрана уже на одной странице.':'Both screens already show the same page.',
 'Эта страница недоступна для безопасного перехода. Откройте её вручную.':'This page cannot be opened safely. Open it manually.',
 'Проверяйте следующие действия':'Review the next actions','Страница изменилась. Проверьте выбранный экран и повторите. Несохранённые изменения могут пропасть.':'The page changed. Check the selected screen and try again. Unsaved changes may be lost.',
 'До 24 экранов. Уберите один, чтобы добавить новый':'Up to 24 screens. Remove one to add another.',
 'Выход за экран':'Horizontal overflow','Малая область нажатия':'Small tap target','Возможное обрезание текста':'Possible text clipping','Возможное перекрытие элемента':'Possible element overlap',
 '0 замечаний вёрстки':'0 layout findings','Выбранный экран':'Selected screen','Автопроверка не оценивает стиль и поведение интерфейса.':'Automatic checks do not assess interface style or behavior.',
 'Страница недоступна':'Page unavailable','Проверяем…':'Checking…','Замечаний в проверенной части нет':'No findings in the checked area','Замечаний вёрстки нет':'No layout findings',
 'проверено не всё':'partially checked','Подтверждено измерением.':'Confirmed by measurement.','Возможно, это часть дизайна. Проверьте вручную.':'This may be intentional. Check manually.',
 'Технические данные':'Technical details','Скрыть в этом проекте':'Hide in this project','Снять выбор':'Clear selection',
 'Проверяем экраны…':'Checking screens…','Замечаний в проверенной части нет.':'No findings in the checked area.','На проверенных экранах замечаний вёрстки нет.':'No layout findings on checked screens.',
 'Без замечаний вёрстки':'No layout findings','Скрытые замечания':'Hidden findings','Связь с Zametno потеряна':'Connection to Zametno lost',
 'Проверьте состояние экрана':'Check screen state','Ссылка':'Link','Кнопка':'Button','Поле ввода':'Input','Список':'Select','Изображение':'Image','Иконка':'Icon','Видео':'Video',
 'Абзац':'Paragraph','Заголовок':'Heading','Подпись':'Label','Навигация':'Navigation','Верхняя панель':'Header','Нижняя панель':'Footer','Форма':'Form','Элемент':'Element',
 'Наведите на элемент и нажмите на него. Esc — выход':'Hover over an element and click it. Esc to exit',
 'экран недоступен':'screen unavailable','элемент не найден':'element not found','на исходном экране несколько похожих элементов':'multiple matches on the source screen','скрыто':'hidden','элемент найден':'element found',
 'Сохраните или отмените описание дефекта.':'Save or cancel the defect description.',
 'Замечание изменилось. Дождитесь проверки и выберите его снова.':'The finding changed. Wait for the check and select it again.',
 'Не удалось открыть страницу. Возможно, сайт запрещает показ во фрейме':'Could not open the page. The site may block embedding.',
 'Доска отключена. Откройте её заново':'Workspace disconnected. Reopen it.',
 'Выбор устарел, неоднозначен или экран недоступен. Закрепите элемент заново.':'The selection is outdated, ambiguous or unavailable. Pin the element again.',
 'Отозвать доступ к текущему элементу':'Revoke access to the current element','Вставьте запрос в чат агента. Доступ — 2 минуты.':'Paste the request into the agent chat. Access lasts 2 minutes.',
 'Дефект сохранён':'Defect saved','Добавлено вручную':'Added manually','Передан':'Shared','Передача не подтверждена':'Sharing not confirmed','Что получит агент':'What the agent will receive',
 'Удалить':'Delete','Удалить этот дефект?':'Delete this defect?','Дефект удалён.':'Defect deleted.',
 'Доступ истёк. Разрешите передачу заново.':'Access expired. Allow sharing again.','Доступ разрешён. Скопируйте запрос и отправьте его агенту.':'Access granted. Copy the request and send it to the agent.',
 'Доступ отозван.':'Access revoked.','Скопировано':'Copied','Запрос скопирован. Отправьте его агенту.':'Request copied. Send it to the agent.',
 'Не удалось скопировать. Скопируйте запрос вручную.':'Could not copy. Copy the request manually.',
 'Сохраните или отмените заметку перед сменой элемента.':'Save or cancel the note before selecting another element.',
 'Опишите, что нужно исправить.':'Describe what needs fixing.',
 'Дефект передан агенту.':'Defect shared with the agent.',
 'Не удалось подтвердить передачу. Для повтора отзовите доступ, выберите запись и разрешите передачу заново.':'Could not confirm sharing. Revoke access, select the defect and allow sharing again.',
 'Не удалось подтвердить передачу. Выберите дефект и разрешите передачу заново.':'Could not confirm sharing. Select the defect and allow sharing again.',
 'Сравнить замер':'Compare measurement','Сравнить с замером до исправления':'Compare with the measurement before the fix','Сохранить замер до исправления':'Save measurement before the fix',
 'Обновите экраны, повторите шаги и выберите тот же элемент. Замер доступен 15 минут.':'Refresh the screens, repeat the steps and select the same element. The measurement is available for 15 minutes.',
 'Сравниваем экраны…':'Comparing screens…','Замечание устранено по замерам':'Resolved according to measurements','Замечание осталось':'Finding remains','Новые замечания':'New findings',
 'Схемы отличаются.':'Diagrams differ.','Схемы совпадают.':'Diagrams match.','Для передачи измерений агенту откройте предпросмотр данных.':'Open the data preview to share measurements with the agent.',
 'Не удалось сравнить. Обновите экраны разных размеров, повторите шаги и выберите тот же элемент, для которого сохранили замер.':'Could not compare. Refresh the different screen sizes, repeat the steps and select the same measured element.',
 'Запустить сценарий через агента?':'Run a scenario through the agent?',
 'Сценарий обновит все экраны и приостановит синхронизацию. Агент получит право на один запуск.':'The scenario will reload all screens and pause sync. The agent will be allowed to run it once.',
 'Разрешить запуск':'Allow run','Проверяем':'Checking','Подтверждено':'Verified','Не проверено':'Not checked','Не удалось проверить':'Could not check',
 'изменилась страница':'page changed','Загружаем страницу':'Loading page','Страница не загрузилась вовремя':'Page did not load in time','Открылась другая страница':'A different page opened',
 'подготовка к тесту':'test preparation','Найдено несколько подходящих элементов':'Multiple matching elements found','Элемент не найден':'Element not found',
 'Элемент не появился вовремя':'Element did not appear in time','Не дождались нужного состояния':'Expected state did not appear in time',
 'Итог уже виден или найдено несколько подходящих элементов':'Result is already visible or multiple matches were found','Кнопка недоступна для сценария':'Button unavailable to the scenario',
 'Не удалось продолжить проверку':'Could not continue the check','Сценарии недоступны. Проверьте настройки проекта и разрешения.':'Scenarios are unavailable. Check project settings and permissions.',
 'Ручной режим':'Manual mode','Новый экран. Запустите сценарий снова':'New screen. Run the scenario again',
 'Сравните ширину страницы и экрана. Проверьте, где элемент выходит за экран.':'Compare the page and screen widths. Check where the element extends beyond the screen.',
 'Сравните границы текста и контейнера, который его обрезает.':'Compare the bounds of the text and the clipping container.',
 'Проверьте, перекрыт ли элемент в отмеченных точках.':'Check whether the element is covered at the marked points.',
 'Проверьте, удобно ли нажимать на элемент. Минимальный размер для этой проверки — 24 CSS-пикселя.':'Check whether the element is easy to tap. The minimum size for this check is 24 CSS pixels.',
 'Текст выходит за границу контейнера':'Text extends beyond its container',
}));
// Patterns match only fixed, product-owned composite messages, with runtime
// values captured rather than interpreted as translation keys.
const patterns=[
 [/^Готовы (\d+) из (\d+)$/,(a,b)=>a+' of '+b+' ready'],
 [/^ожидаем: (\d+)$/ ,n=>'waiting: '+n],[/^не совпадают: (\d+)$/ ,n=>'different: '+n],[/^подтверждено (\d+\/\d+)$/,v=>'verified '+v],
 [/^Замечания вёрстки · (\d+)$/,n=>'Layout findings · '+n],[/^Дефекты · (\d+)$/,n=>'Defects · '+n],[/^Замечания · (\d+)$/,n=>'Findings · '+n],
 [/^Экран (\d+); Shift — мультивыбор, Enter — на весь холст$/,n=>'Screen '+n+'; Shift — multi-select, Enter — focus'],
 [/^Экран (\d+) · Shift \+ клик — мультивыбор · Двойной клик или Enter — на весь холст · Стрелки — переместить$/,n=>'Screen '+n+' · Shift + click — multi-select · Double click or Enter — focus · Arrow keys — move'],
 [/^Экран (\d+ × \d+) · Элемент ([\d.]+ × [\d.]+ px)$/,(a,b)=>'Screen '+a+' · Element '+b],[/^Экран (\d+ × \d+|\d+)$/,v=>'Screen '+v],
 [/^Сравнить · (\d+)$/,n=>'Compare · '+n],[/^Вернуть (\d+ × \d+)$/,v=>'Reset '+v],
 [/^(горизонтальная|вертикальная) прокрутка до (-?\d+) px$/,(axis,n)=>(axis==='горизонтальная'?'horizontal':'vertical')+' scroll to '+n+' px'],
 [/^(.+) — ((?:горизонтальная|вертикальная) прокрутка.+)$/,(a,b)=>translate(a)+' — '+translate(b)],[/^(.+) прокрутка до (-?\d+) px, (.+)$/,(a,n,b)=>translate(a+' прокрутка до '+n+' px')+', '+translate(b)],
 [/^([\d ×]+) · экран (\d+)$/,(a,b)=>a+' · screen '+b],[/^Открыть экран (\d+) на весь холст$/,n=>'Focus screen '+n],
 [/^Настроить синхронизацию · (\d+ × \d+)$/,v=>'Sync settings · '+v],[/^Убрать (\d+ × \d+)$/,v=>'Remove '+v],[/^Переместить экран (\d+) (выше|ниже)$/,(n,dir)=>'Move screen '+n+' '+(dir==='выше'?'up':'down')],
 [/^(\d+) замечани(?:е|я|й)$/,n=>n+' '+(n==='1'?'finding':'findings')],
 [/^(\d+) замечани(?:е|я|й) на (\d+) экран(?:е|ах)$/,(n,m)=>n+' '+(n==='1'?'finding':'findings')+' on '+m+' '+(m==='1'?'screen':'screens')],
 [/^Проверено (\d+) из (\d+) экранов$/,(a,b)=>'Checked '+a+' of '+b+' screens'],
 [/^На (\d+) экран(?:е|ах)$/,n=>'On '+n+' '+(n==='1'?'screen':'screens')],[/^На всех видимых экранах: (.+)$/,v=>'Across visible screens: '+translate(v)],
 [/^Частично: (\d+)$/,n=>'Partial: '+n],[/^Недоступно: (\d+)$/,n=>'Unavailable: '+n],[/^Проверяем: (\d+)$/,n=>'Checking: '+n],
 [/^Другие экраны · (.+)$/,v=>'Other screens · '+translate(v)],[/^Вернуть · (.+)$/,v=>'Restore · '+v],
 [/^За границей: (.+)$/,v=>'Outside screen: '+v],[/^(.+) при минимуме (.+)$/,(a,b)=>a+' (minimum '+b+')'],[/^Текст: (.+) · контейнер: (.+)$/,(a,b)=>'Text: '+a+' · container: '+b],
 [/^Перекрытие в (\d+) точках$/,n=>'Overlap at '+n+' points'],
 [/^Ширина страницы: (.+) px · ширина экрана: (.+) px · разница: (.+) px$/,(a,b,c)=>'Page width: '+a+' px · screen width: '+b+' px · difference: '+c+' px'],
 [/^Размер (.+) px · проверяемый минимум (.+) px$/,(a,b)=>'Size '+a+' px · checked minimum '+b+' px'],
 [/^Фрагмент \(x, y, w, h\) (.+) px · контейнер (.+) px · содержимое (.+) px · overflow (.+)$/,(a,b,c,d)=>'Fragment (x, y, w, h) '+a+' px · container '+b+' px · content '+c+' px · overflow '+d],
 [/^Перекрывает (.+) · прямоугольник (.+) px · точки \(доли ширины, высоты\) (.+)$/,(a,b,c)=>'Covered by '+a+' · rectangle '+b+' px · points (width and height fractions) '+c],
 [/^Правило: (.+)$/,v=>'Rule: '+v],[/^Селектор: (.+)$/,v=>'Selector: '+v],
 [/^Границы \(x, y, ширина, высота\): (.+)$/,v=>'Bounds (x, y, width, height): '+v],
 [/^(.*) · прокрутка (.+)$/,(a,b)=>a+' · scroll '+b],[/^Выберите (.+?)\. (.+)$/,(a,b)=>'Select '+a+'. '+translate(b)],
 [/^Выходит за экран на (.+) px$/,v=>'Extends past screen by '+v+' px'],[/^Страница шире экрана на (.+) px$/,v=>'Page is '+v+' px wider than screen'],
 [/^Малая область нажатия: (.+) px$/,v=>'Small tap target: '+v+' px'],[/^Элемент перекрыт в трёх точках: (.+)$/,v=>'Element covered at three points: '+v],
 [/^Контейнер: (.+)$/,v=>'Container: '+v],[/^похожих элементов: (\d+)$/,n=>'matching elements: '+n],
 [/^Ширина экрана (\d+) в CSS px · ← → · Shift ±10$/,n=>'Screen '+n+' width in CSS px · ← → · Shift ±10'],
 [/^Выбрать дефект (\d+)$/,n=>'Select defect '+n],[/^Удалить дефект (\d+)$/,n=>'Delete defect '+n],
 [/^Вставьте код в чат агента в течение 2 минут: (.+)$/,v=>'Paste the code into the agent chat within 2 minutes: '+v],
 [/^Шаг (\d+) · (.+)$/,(n,v)=>'Step '+n+' · '+translate(v)],
 [/^(Замечание устранено по замерам|Замечание осталось|Новые замечания) · (.+) px\. (Схемы отличаются\.|Схемы совпадают\.) Для передачи измерений агенту откройте предпросмотр данных\.$/,(a,b,c)=>translate(a)+' · '+b+' px. '+translate(c)+' '+translate('Для передачи измерений агенту откройте предпросмотр данных.')],
 [/^(.+)\. $/,v=>translate(v)+'. ']
];
function translate(value){
 const exact=dictionary.get(value);if(exact)return exact;
 const trimmed=value.trim();
 if(trimmed!==value&&dictionary.has(trimmed))return value.replace(trimmed,dictionary.get(trimmed));
 for(const [regex,fn] of patterns){const match=value.match(regex);if(match)return fn(...match.slice(1))}
 if(value.includes('\n'))return value.split('\n').map(translate).join('\n');
 if(value.includes(' · '))return value.split(' · ').map(translate).join(' · ');
 if(value.endsWith('.')&&dictionary.has(value.slice(0,-1)))return dictionary.get(value.slice(0,-1))+'.';
 return value;
}
let chosen='ru';
const texts=new WeakMap(),attrs=new WeakMap(),values=new WeakMap();
export const locale=()=>chosen;
export function t(ru,en){return chosen==='en'?(en??translate(String(ru))):String(ru)}
function write(node,property,value){if(node[property]!==value)node[property]=value}
export function ltext(node,ru,en){
 const binding=[String(ru),en];texts.set(node,binding);
 write(node,node.nodeType===3?'data':'textContent',t(...binding));return node;
}
export function lattr(node,name,ru,en){
 let bindings=attrs.get(node);if(!bindings)attrs.set(node,bindings=new Map());
 bindings.set(name,[String(ru),en]);const value=t(ru,en);
 if(node.getAttribute(name)!==value)node.setAttribute(name,value);return node;
}
export function originalAttr(node,name){return attrs.get(node)?.get(name)?.[0]??node.getAttribute(name)}
export function clearAttr(node,name){attrs.get(node)?.delete(name);node.removeAttribute(name)}
export function lvalue(node,ru,en){values.set(node,[String(ru),en]);write(node,'value',t(ru,en))}
export function forgetText(node){texts.delete(node)}
export function loption(ru,value,en){return ltext(new Option('',value),ru,en)}
function refreshBindings(){
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
 for(let node=walker.currentNode;node;node=walker.nextNode()){
   const text=texts.get(node);if(text)write(node,node.nodeType===3?'data':'textContent',t(...text));
   const attributes=attrs.get(node);if(attributes)for(const [name,binding] of attributes){
     const value=t(...binding);if(node.getAttribute(name)!==value)node.setAttribute(name,value)
   }
   const value=values.get(node);if(value)write(node,'value',t(...value))
 }
}
let persistence=Promise.resolve();
export function setLocale(next,{persist=true}={}){
 if(!['ru','en'].includes(next)||next===chosen)return;
 chosen=next;document.documentElement.lang=chosen;refreshBindings();
 document.querySelectorAll('[data-locale]').forEach(button=>button.setAttribute('aria-checked',String(button.dataset.locale===chosen)));
 window.dispatchEvent(new CustomEvent('zametno:localechange',{detail:{locale:chosen}}));
 if(persist)persistence=persistence.catch(()=>{}).then(async()=>{
   await fetch('ui-preferences',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({locale:next})});
 }).catch(()=>{});
}
export function initLocale(preference='ru'){
 // Bind static author-owned labels exactly once, before any project data or
 // dynamic UI has been inserted. Text nodes preserve nested SVG/counters.
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
 for(let node=walker.currentNode;node;node=walker.nextNode()){
   if(node.nodeType===3&&dictionary.has(node.data.trim())&&!node.parentElement.closest('[data-locale]'))ltext(node,node.data);
   if(node.nodeType===1)for(const name of ['title','aria-label','aria-description','placeholder','label','data-tip']){
     const raw=node.getAttribute(name);if(raw&&translate(raw)!==raw)lattr(node,name,raw);
   }
 }
 chosen=preference==='en'?'en':'ru';document.documentElement.lang=chosen;refreshBindings();
 const trigger=document.querySelector('#brandMenuToggle'),menu=document.querySelector('#brandMenuItems'),root=document.querySelector('#brandMenu');
 if(!trigger||!menu)return;
 const items=[...menu.querySelectorAll('button')];
 const close=(focus=false)=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus()};
 const open=(last=false,keyboard=false)=>{menu.toggleAttribute('data-instant',keyboard);menu.hidden=false;trigger.setAttribute('aria-expanded','true');(last?items.at(-1):items[0]).focus()};
 items.forEach(item=>{if(item.dataset.locale)item.setAttribute('aria-checked',String(item.dataset.locale===chosen));
   item.addEventListener('click',()=>{if(item.dataset.locale)setLocale(item.dataset.locale);close(true);if(item.id==='restartTour')window.dispatchEvent(new CustomEvent('zametno:restart-tour'))});
 });
 trigger.addEventListener('click',e=>menu.hidden?open(false,!e.detail):close(true));
 root.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!menu.hidden){e.preventDefault();e.stopPropagation();close(true);return}
   if(e.key==='Tab'&&!menu.hidden){close();return}
   if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
   e.preventDefault();e.stopPropagation();
   if(menu.hidden){open(e.key==='ArrowUp'||e.key==='End',true);return}
   const index=items.indexOf(document.activeElement);
   items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
 });
 document.addEventListener('pointerdown',e=>{if(!root.contains(e.target))close()},true);
 root.addEventListener('focusout',e=>{if(e.relatedTarget&&!root.contains(e.relatedTarget))close()});
}
