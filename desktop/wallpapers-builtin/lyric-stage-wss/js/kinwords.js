/*
 * Lyric Stage — words that act out what they mean, for the "Kinetic" lyrics
 * style (js/kinetic.js). A word that falls drops, a word that burns flickers,
 * "sky", "space", "ocean", "lava"… show a picture in their letters, "turn to
 * stone" turns into "stone" made of stone; a few words also reach the whole
 * screen (rain, snow, night, sun, lightning). The words are recognized in the languages songs
 * are most often sung in: English, Portuguese, Spanish, French, Italian,
 * German, Russian, Japanese, Korean and Chinese.
 *
 * Every effect is short and cheap: animations of transform, opacity and
 * filter (the compositor runs them), a few small particles, pictures that do
 * not move inside the word. Each starts as the word shows up, its first pose
 * already on, and moves when the word is sung (ctx.delay later).
 *
 * API (kinetic.js): kindOf(word), phrases(words, title) → { marks, title,
 * morph }, play(span, ctx), morph(span, ctx), morphPlan(words), prepare(lines)
 * (a new song: its pictures painted ahead of time), reset(); for tests:
 * paint(kind), ready(kind), TEXTURES.
 * ctx: { delay (ms until sung), hold (s the word lasts), react (0–2), flashes,
 * screen (whole-screen effects allowed), root, under, over (the layers behind
 * and in front of the words), light (the accent light), flash(x, y), line
 * (the line: g, P, spans), left (s left in the line), mid (0–1) }.
 */
(function (Lyric) {
  'use strict';

  // ---------------------------------------------------------------------------
  // The words, one list per effect (lower case, accents ignored; a trailing *
  // matches any ending, for Korean particles and the like). The first list a
  // word is in wins.
  // ---------------------------------------------------------------------------
  const WORDS = {
    sky:
      'sky skies skyline heaven heavens céu céus cielo cielos ciel cieux himmel небо небеса небес 空* 青空 大空 天空 하늘*',
    space:
      'space galaxy galaxies universe cosmos cosmic espaço universo galáxia galáxias cosmo cósmico espacio galaxia ' +
      'espace univers galaxie spazio galassia weltall weltraum universum kosmos космос вселенная галактика 宇宙 銀河 ' +
      '우주* 은하* 银河 太空 星系',
    // more pictures in the letters
    ocean:
      'ocean oceans sea seas tide oceano oceanos mar mares maré océano océanos marea océan océans mer marée mare oceani ' +
      'ozean meer flut океан море 海* 바다* 海洋 大海',
    lava:
      'lava lavas magma volcano volcanoes molten eruption vulcão vulcões erupção volcán volcanes erupción volcan ' +
      'éruption vulcano vulkan vulkane вулкан лава магма 溶岩 火山 マグマ 용암* 화산* 岩浆',
    stone:
      'stone stones rock rocks boulder pedra pedras rocha rochas piedra piedras roca rocas pierre pierres roche rocher ' +
      'pietra pietre roccia sasso stein steine fels felsen камень камни скала 石 岩 돌 돌이 돌을 바위* 石头 岩石',
    forest:
      'forest forests woods jungle tree trees floresta florestas árvore árvores selva selvas bosque bosques árbol ' +
      'árboles forêt forêts arbre arbres foresta foreste bosco albero alberi wald wälder baum bäume лес леса дерево ' +
      'деревья 森 林 木 숲* 나무* 森林 树 树林',
    flowers:
      'flower flowers bloom blooming blossom blossoms garden petals flor flores florescer jardim jardins pétalas ' +
      'florecer jardín pétalos fleur fleurs fleurir jardin pétales fiore fiori giardino petali blume blumen blüte ' +
      'blüten garten цветы цветок цветёт сад 花* 桜 꽃* 정원* 花园 花朵',
    sunset:
      'sunset sunsets dusk twilight sundown entardecer crepúsculo poente ocaso atardecer anochecer crépuscule ' +
      'tramonto crepuscolo sonnenuntergang dämmerung abendrot закат сумерки 夕日 夕焼け* 黄昏 노을* 석양* 日落 夕阳 晚霞',
    storm:
      'storm storms stormy thunderstorm tempest tempestade tempestades tormenta tormentas tempestad tempête tempêtes ' +
      'orage orages tempesta temporale sturm gewitter unwetter буря гроза шторм 嵐 폭풍* 风暴 暴风雨',
    city:
      'city cities town downtown street streets cidade cidades rua ruas ciudad ciudades calle calles ville villes rue ' +
      'rues città strada strade stadt städte straße straßen город города улица улицы 街 都会 都市 도시* 거리* 城市 街道',
    aurora: 'aurora auroras aurore polarlicht nordlicht オーロラ 오로라* 极光 極光',
    desert:
      'desert deserts dune dunes sand sands deserto desertos duna dunas areia desierto desiertos arena arenas désert ' +
      'déserts sable sabbia wüste düne dünen пустыня песок дюны 砂漠 砂 사막* 모래* 沙漠 沙子',
    glitter:
      'glitter glittering sparkle sparkles sparkling shimmer shimmering diamond diamonds glamour purpurina brilhante ' +
      'brilhantes diamante diamantes escarcha brillante brillantes paillettes diamant diamants scintille brillantini ' +
      'diamanti glitzer glitzern glitzert funkeln diamanten блёстки блеск бриллиант алмаз キラキラ ダイヤ* 반짝* 다이아* ' +
      '闪闪 钻石 闪亮',
    metal:
      'metal metals metallic steel iron chrome metálico aço ferro cromo acero hierro métal acier fer metallo acciaio ' +
      'metall stahl eisen chrom металл сталь железо 金属 鋼 鉄 鋼鉄 쇠 강철* 금속* 钢 铁 钢铁',
    matrix:
      'matrix code codes digital binary hacker hack cyber virtual pixel pixels código códigos binário binária binario ' +
      'binaria binaire numérique codice digitale binär код цифровой матрица コード デジタル 코드* 디지털* 代码 数字',
    blood:
      'blood bloody bleed bleeding bled sangue sangrar sangrando sangra sangre sangrienta sangriento saigne saigner ' +
      'sanguinare sanguina blut blutet bluten кровь кровавый 血 피 피가 피를 鲜血 流血',
    cloud:
      'cloud clouds cloudy nuvem nuvens nublado nube nubes nuage nuages nuageux nuvola nuvole nuvoloso wolke wolken ' +
      'bewölkt облако облака тучи туча 雲* 구름* 云 云朵 乌云',
    sun:
      'sun suns sunshine sunlight sunrise sunny sol sóis ensolarado soleil sole sonne sonnenschein солнце солнца ' +
      'солнечный 太陽* 日差し 阳光 陽光 太阳* 태양* 햇살* 햇빛*',
    moon: 'moon moonlight lua luar luna lune mond mondlicht луна 月* 달 달이 달을 달빛* 月亮 月光',
    star: 'star stars starry starlight estrela estrelas estrella estrellas étoile étoiles stella stelle stern sterne звезда звёзды 星* 별 별이 별을 별빛* 星星 星光',
    light:
      'light lights shine shines shining glow glowing bright brighter luz luzes brilha brilhar brilho brilhando luces ' +
      'brilla brillar brillo lumière lumières brille briller luce luci brillare licht lichter leuchten leuchtet glanz ' +
      'свет сияние сияет светит 光* 輝* 빛 빛이 빛을 빛나* 光芒 闪耀 亮',
    lightup:
      'acender acende acendeu acendo ilumina iluminar iluminou encender enciende encendió allume allumer illumine ' +
      'accendi accende illumina aufleuchten зажги зажигай 灯す 켜* 点亮',
    dark:
      'dark darkness darker night nights midnight escuro escura escuridão noite noites meianoite oscuro oscura ' +
      'oscuridad noche noches medianoche sombre obscurité nuit nuits minuit buio scuro oscurità notte notti ' +
      'mezzanotte dunkel dunkelheit nacht nächte mitternacht тьма темно тёмный ночь ночи полночь 闇 夜* 暗い 어둠* ' +
      '어두* 밤 밤이 밤에 밤을 黑暗 夜晚 午夜',
    rain: 'rain rains raining rainy raindrop raindrops chuva chuvas chove chovendo garoa lluvia llueve lloviendo pluie pleut pleuvoir pioggia piove regen regnet дождь дожди 雨* 비 비가 비를 下雨',
    snow: 'snow snowing snowflake snowflakes snowy neve nevando nevasca nieve nieva neige neiger nevica schnee schneit снег снежинка 雪* 눈송이* 눈꽃* 下雪',
    ice:
      'ice icy frozen freeze freezing cold colder gelo gelado gelada congelado congelada congelar frio fria hielo ' +
      'helado helada frío fría glace glacé glacée gelé gelée froid froide ghiaccio ghiacciato freddo fredda eisig ' +
      'gefroren kalt kälte лёд ледяной замёрз холод холодно 氷* 凍* 冷たい 寒い 얼음* 얼어* 차가운* 추워* 冰 冰冷 冻 冷',
    fire:
      'fire fires burn burns burning burned flame flames blaze inferno fogo chama chamas queima queimando queimar ' +
      'incêndio fuego llamas quema quemando arde incendio feu flamme flammes brûle brûler incendie fuoco fiamma fiamme ' +
      'brucia bruciare feuer flammen brennt brennen огонь пламя горю горит пожар 火* 炎* 燃え* 불 불이 불꽃* 불타* 火焰 燃烧',
    lightning:
      'lightning thunder bolt raio raios trovão trovões relâmpago relâmpagos rayo rayos trueno relámpago éclair ' +
      'foudre tonnerre fulmine tuono lampo blitz donner молния гром 雷* 稲妻 번개* 천둥* 闪电 打雷',
    wind: 'wind winds windy breeze hurricane vento ventos brisa ventania furacão viento sopla huracán vent brise souffle ouragan brezza soffia uragano weht ветер ветра ураган 風* 바람* 风 狂风',
    wave: 'wave waves surf onda ondas ola olas vague vagues welle wellen волна волны 波* 파도* 波浪',
    rainbow: 'rainbow rainbows colors colours colorful arcoíris cores colorido colorida colores arcenciel couleurs coloré arcobaleno colori colorato regenbogen farben bunt радуга цвета разноцветный 虹* 무지개* 彩虹 彩色',
    gold: 'gold golden money cash rich ouro dourado dourada dinheiro grana rico rica oro dorado dorada dinero doré dorée riche dorato soldi ricco geld reich золото золотой деньги богатый 金* お金 금 금빛* 돈 부자* 黄金 钱 金色',
    neon: 'neon neons néon neón неон ネオン 네온* 霓虹',
    shadow: 'shadow shadows sombra sombras ombre ombres ombra schatten тень тени 影* 그림자* 影子 阴影',
    half: 'half halves halfway metade metades meia mitad mitades medio moitié demi demie metà mezzo mezza halb halbe hälfte половина половину 半分 半 一半 절반* 반쪽*',
    door: 'door doors doorway gate gates porta portas portão portões puerta puertas portón porte portes portail tür türen tor дверь двери дверью ворота 扉 ドア* 門 门 문 문을 문이 문은 문에 문도 대문*',
    switch:
      'switch switched switches switching swap swapped swapping change changed changes changing trade exchange flip ' +
      'flipped trocar troca trocou troco trocando mudar muda mudou mudança mudanças inverter inverte cambiar cambia ' +
      'cambió cambio cambios intercambio changer changé échange échanger cambiare cambiato scambio wechseln wechsel ' +
      'tauschen tausch ändern поменять меняю меняться обмен перемены 交換 入れ替え 変わる 変える 交换 改变 换 바꿔* 바뀌*',
    wrong:
      'wrong mistake mistakes error errors fault false lie lies liar errado errada errados erro erros mentira mentiras ' +
      'mentiroso mentirosa falso falsa culpa equivocado equivocada faux fausse erreur mensonge mensonges tort sbagliato ' +
      'sbagliata errore bugia bugie colpa falsch fehler lüge lügen schuld неправ неправа ошибка ошибки ложь враньё 間違い ' +
      '間違 嘘 错 錯 谎言 謊言 틀렸* 잘못* 거짓*',
    yes: 'yes sim oui да はい',
    stop: 'stop stops stopped halt pare parar parou detente detener paró arrête arrêter ferma fermare basta halte stopp стоп стой остановись 止まれ 止め* ストップ 멈춰* 그만* 停 停止 停下',
    cut: 'cut cuts cutting slash slice 切る 切って cortar corta corte cortou cortó couper coupe coupé tagliare taglia taglio schneiden schnitt резать порез разрез 잘라* 베어* 割 斩',
    echo: 'echo echoes eco ecos écho échos echi эхо こだま 響* 메아리* 回声 回音',
    mirror: 'mirror mirrors reflection espelho espelhos reflexo espejo espejos reflejo miroir miroirs reflet specchio specchi riflesso spiegel spiegelbild зеркало отражение 鏡* 거울* 镜子 镜 倒影',
    secret: 'secret secrets hide hiding hidden segredo segredos esconder esconde escondido escondida secreto secretos cacher cache caché segreto segreti nascondere nascosto geheimnis versteck verstecken geheim секрет тайна прятать скрыт 秘密 隠* 비밀* 숨겨* 숨어* 隐藏 藏',
    cage: 'cage caged prison jail locked trapped chains jaula prisão preso presa cadeia correntes prisión cárcel cadenas enfermé prisonnier chaînes gabbia prigione prigioniero catene käfig gefängnis gefangen ketten клетка тюрьма заперт цепи 檻 牢* 鎖 감옥* 갇혀* 새장* 笼 监狱 锁链',
    glitch: 'glitch glitches bug bugs static falha pane falla fallo panne guasto störung сбой глюк バグ ノイズ 오류* 버그* 故障',
    infinite:
      'infinite infinity forever endless eternal eternity infinito infinita eterno eterna eternidade eternidad infini ' +
      'infinie éternel éternité eternità unendlich ewig ewigkeit бесконечный вечно вечность навсегда 永遠 無限 영원* 무한* 永远 无限 永恒',
    clock: 'clock time tick tock seconds relógio tempo hora horas segundos reloj tiempo horloge temps heure heures secondes orologio secondi uhr zeit stunde sekunden часы время секунды 時計 時間* 秒 시계* 시간* 时钟 时间',
    music: 'music musical song songs melody sing singing música músicas canção canções melodia cantar canta cantando canción canciones melodía musique chanson chansons mélodie chanter chante musica canzone canzoni cantare musik lied lieder melodie singen singt музыка песня песни мелодия пой петь 音楽 歌* メロディー 음악* 노래* 멜로디* 音乐 歌曲 旋律',
    cry: 'cry cries crying cried tear tears weep chorar chora chorando chorei choro lágrima lágrimas pranto llorar llora llorando lloré llanto pleurer pleure pleurs larme larmes piangere piange pianto lacrima lacrime weinen weint träne tränen плачь плакать плачу слёзы 泣* 涙 울어* 울지* 눈물* 哭 眼泪 泪',
    break:
      'break breaks breaking broke broken shatter shattered crack cracked quebrar quebra quebrou quebrado quebrada ' +
      'partido partida despedaçado romper rompe rompió roto rota briser brise brisé brisée cassé cassée casser rompere ' +
      'rotto rotta spezzato brechen bricht gebrochen zerbrochen разбит разбитый ломать сломан 壊* 割れ* 부서* 깨져* 깨진* 碎 破碎 打破',
    scatter: 'desmoronar desmorona desmoronou desmoronando despedaçar despedaça despedaçou pedaços pieces pedazos morceaux pezzi stücke осколки',
    kiss: 'kiss kisses kissing kissed beijo beijos beijar beija beijando beso besos besar besa baiser bisou bisous embrasse embrasser bacio baci baciare bacia kuss küsse küssen küss поцелуй целуй целовать キス 口づけ 키스* 뽀뽀* 吻 亲吻',
    eye: 'eye eyes look looking blink stare olho olhos olhar olha ojo ojos mirar mira mirada œil oeil yeux regarde regarder occhio occhi guarda guardare auge augen schau blick глаз глаза взгляд смотри 目 瞳 見て 눈 눈을 눈이 눈빛* 眼 眼睛 看',
    breathe: 'breathe breath breathing respirar respira respiro fôlego aliento respirer respire respirare atmen atem atme дыши дышать дыхание 息* 呼吸 숨 숨을 숨이 호흡* 气息',
    dream: 'dream dreams dreaming dreamed sonho sonhos sonhar sonhando sueño sueños soñar soñando rêve rêves rêver sogno sogni sognare traum träume träumen сон мечта сны мечтать 夢* 꿈* 梦 梦想',
    scream: 'scream screaming screamed shout shouting yell grito gritar grita gritando gritei crier crie cri urlare urla urlo grido schreien schrei schreit кричу кричать крик 叫ぶ 叫び 소리쳐* 외쳐* 喊',
    jump: 'jump jumps jumping jumped bounce pular pula pulando pulo salto saltar salta sauter saute saut saltare springen springt sprung прыжок прыгай прыгать 跳* 점프* 跳跃',
    dance: 'dance dances dancing danced dançar dança dançando danço bailar baila bailando danza bailo danser danse dansant ballare balla ballo tanzen tanz tanzt танцуй танцевать танец 踊* ダンス 춤* 跳舞 舞蹈 舞',
    run: 'run runs running ran fast faster speed rush hurry race correr corre correndo corri rápido rápida velocidade pressa corriendo prisa velocidad courir cours vite rapide vitesse correre veloce velocità fretta rennen renn schnell lauf laufen eile бег бежать беги быстро скорость 走* 速* 急げ 달려* 빨리* 跑 快 奔跑 速度',
    drunk: 'drunk dizzy wasted tipsy bêbado bêbada tonto tonta embriagado tontura borracho borracha mareado mareada ebrio ivre étourdi soûl saoul ubriaco ubriaca betrunken schwindlig пьяный пьяная 酔* 취해* 어지러* 醉 晕',
    backwards: 'backwards backward reverse reversed invertido inverso revés envers rovescio sottosopra rückwärts umgekehrt задом 逆* 거꾸로* 반대로* 倒 反过来',
    open: 'open opens opened opening abrir abre abriu abro aberto aberta abierto abierta ouvrir ouvre ouvert ouverte aprire apre aperto aperta öffnen offen öffne открой открыть открыт 開* 열어* 열려* 打开 开',
    close: 'close closes closed closing shut fechar fecha fechou fechado fechada cerrar cierra cerrado cerrada fermer ferme fermé fermée chiudere chiude chiuso chiusa schließen geschlossen schließ закрой закрыть закрыт 閉* 닫아* 닫혀* 关 关闭',
    together: 'together united unite juntos juntas unidos união ensemble unis insieme uniti zusammen vereint вместе 一緒* 共に 함께* 같이* 一起',
    apart: 'apart separated separate divided separados separadas separar distantes séparés séparer separati separare getrennt auseinander врозь отдельно порознь 離れ* バラバラ 따로* 分开 分离',
    left: 'left esquerda izquierda gauche sinistra links лево налево 左 왼쪽* 左边',
    fly: 'fly flying flew flies wings soar soaring voar voa voo voando voou asas volar vuela vuelo volando alas voler vole envoler envole ailes volare vola volo ali fliegen fliegt flieg flügel лететь лечу летать летим крылья 飛* 翼 날아* 날개* 飞 飞翔 翅膀',
    fall:
      'fall falls falling fell fallen drop drops dropping dropped down sink sinking sank crash crashing crashed ' +
      'gravity collapse cair cai caio caiu caindo caí caímos desabar desaba desabou afundar afunda afundo ' +
      'afundando chão abaixo caer cae caigo cayó cayendo caída caídas abajo hundir hundo hunde tomber tombe tombé ' +
      'tombant chute couler bas cadere cade cado caduto caduta cadendo giù fällt fiel fallend sinken sinkt runter ' +
      'hinunter absturz падать падаю падает упал упала упали вниз падение 落ちる 落ちて 落ち 落下 墜落 坠落 掉 떨어*',
    rise:
      'rise rises rising rose risen up high higher highest float floating lift lifted climb climbing subir sobe subo ' +
      'subiu subindo alto alta altos altura flutuar flutua flutuando levantar levanta levantou ergue arriba sube subió ' +
      'flotar flota monter haut haute salire steigen steigt hoch oben schweben вверх взлёт высоко 上がる 上へ ' +
      '舞い上がる 升 起飞 올라* 높이*',
    spin:
      'spin spins spinning spun turn turns turning turned around twist twisting round roll rolling circle circles ' +
      'world whirl spiral revolve girar gira giro girando girou rodar roda rodando rodopio voltas mundo redor vuelta ' +
      'vueltas tourner tourne tournant tour monde autour girare mondo intorno drehen dreht dreh welt kreis herum ' +
      'кружить кружится кружусь вращаться мир вокруг 回る 回って 世界 旋转 转 돌아* 세상* 세계*',
    shake:
      'shake shaking shook tremble trembling shiver shivering scared nervous rage angry crazy insane earthquake tremer ' +
      'treme tremendo tremo medo raiva louco louca loucura temblar tiembla tiemblo temblando miedo rabia loco loca ' +
      'locura trembler tremble tremblant peur rage fou folle tremare trema paura rabbia pazzo pazza zittern zittert ' +
      'angst wut verrückt дрожь дрожу дрожит страх ярость безумный безумие 震え 震える 怖い 怒り 颤抖 害怕 愤怒 疯 떨려* 무서* 미쳐*',
    boom:
      'explode exploding exploded explosion boom bang blow blowing burst blast bomb kaboom pop explodir explode ' +
      'explodiu explosão bomba bum estoura estourar estourou explotar explota explotó explosión estalla estallar ' +
      'exploser explose explosé bombe boum esplodere esplode esplosione explodieren explodiert knall взрыв взорвать бомба ' +
      'бум 爆発 爆弾 爆炸 炸弹 爆 폭발* 터져* 펑',
    small:
      'whisper whispers whispering quiet small little soft softly shh tiny silent silence sussurro sussurra sussurrar ' +
      'sussurrando baixinho silêncio pequeno pequena pequenino quieto quieta calado calada susurro susurra susurrar ' +
      'pequeño pequeña callado callada bajito murmure murmurer chuchote chuchoter petit petite doucement sussurrare ' +
      'piccolo piccola silenzio flüstern flüstert leise klein kleine stille шёпот шепчу тихо тишина маленький ' +
      'маленькая ささやき 囁く 静か 小さな 小さい 低语 安静 속삭* 조용* 작은',
    big:
      'loud louder big bigger huge giant massive everything enorme gigante grande tudo sempre todo siempre énorme géant ' +
      'grand tout toujours tutto riesig groß alles immer громко огромный всё 大きな 全部 大声 巨大 一切 커다란* 전부*',
    fade:
      'fade fading faded gone disappear disappeared vanish vanished away lost goodbye ghost empty sumir sumiu sumindo ' +
      'desaparecer desapareceu desaparece adeus fantasma vazio vazia perdido perdida longe desapareció adiós vacío ' +
      'vacía lejos disparaître disparu disparue adieu fantôme vide perdu perdue loin sparire sparito svanire addio ' +
      'vuoto vuota perso persa lontano verschwinden verschwunden weg leer verloren geist abschied исчез исчезла ' +
      'исчезнуть прощай пустой пустота потерян призрак далеко 消える 消えた 消えて さよなら 幽霊 空っぽ 消失 再见 再見 空虚 幽灵 사라* 안녕 텅* 잃어*',
    stretch:
      'stretch long longer slow slowly wait waiting longo longa devagar lento lenta esperar espera esperando largo ' +
      'larga despacio longue lent lente lentement attendre attends lungo lunga aspettare aspetto lang lange langsam ' +
      'warten warte долго медленно жду ждать 長い ゆっくり 待って 待つ 慢 漫长 等待 길게* 천천히* 기다려*',
    pulse:
      'heart hearts love loving beat beating pulse alive coração amor amo pulsa pulsando batida vivo viva corazón ' +
      'latido latiendo cœur coeur amour aime battre vivant cuore amore batte battito herz liebe lieb schlag ' +
      'lebendig сердце любовь люблю живой 心 愛 鼓動 心臓 爱 心跳 심장* 사랑* 두근*',
  };
  // Color names take their color
  const COLORS = {
    '#ff3b3b': 'red vermelho vermelha rojo roja rouge rosso rossa rot rote красный красная 赤* 빨간* 红 紅',
    '#3d8bff': 'blue azul bleu bleue blu blau синий синяя голубой 青* 파란* 蓝 藍',
    '#36d06a': 'green verde vert verte grün зелёный зеленый 緑* 초록* 绿 綠',
    '#ffd83b': 'yellow amarelo amarela amarillo amarilla jaune giallo gialla gelb жёлтый 黄色* 노란* 黄',
    '#ff8a2a': 'orange laranja naranja arancione оранжевый オレンジ 주황* 橙',
    '#a65bff': 'purple violet roxo roxa púrpura morado morada violeta viola lila фиолетовый 紫* 보라*',
    '#ff6fb5': 'pink rosa rose розовый ピンク 분홍* 粉红 粉紅',
    '#ffffff': 'white branco branca blanco blanca blanc blanche bianco bianca weiß белый белая 白* 하얀* 白',
    black: 'black preto preta negro negra noir noire nero nera schwarz чёрный черный 黒* 검은* 黑',
    '#c9d1dc': 'silver gray grey prata cinza cinzento plata gris argent grigio argento silber grau серебро серый 銀* 灰色 은빛* 회색* 银 灰',
  };

  // A word in the loose form the lists are matched in
  const key = (w) =>
    String(w || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}']/gu, '')
      .replace(/^'+|'+$/g, '');
  const EXACT = new Map(),
    PREFIX = [];
  function addList(kind, list) {
    for (const raw of list.split(/\s+/)) {
      if (!raw) continue;
      const star = raw.endsWith('*'),
        k = key(star ? raw.slice(0, -1) : raw);
      if (star) PREFIX.push([k, kind]);
      else if (!EXACT.has(k)) EXACT.set(k, kind);
    }
  }
  for (const kind of Object.keys(WORDS)) addList(kind, WORDS[kind]);
  for (const c of Object.keys(COLORS)) addList('color:' + c, COLORS[c]);

  // The effect a word acts out ('fall', 'sky', 'color:#ff3b3b'…), or null
  function kindOf(w) {
    const k = key(w);
    if (!k) return null;
    const e = EXACT.get(k);
    if (e) return e;
    for (const [p, kind] of PREFIX) if (k.startsWith(p)) return kind;
    return null;
  }

  // ---------------------------------------------------------------------------
  // Phrases: what only a few words together mean
  // ---------------------------------------------------------------------------
  const TURN = {
    en: /^(turn|turns|turned|turning)$/,
    pt: /^(vira|virar|virou|viram|virei|viro|viramos|virando|viraram|transforma|transformar|transformou|transformam|transformei|transformando|transformo|transformaram)$/,
    es: /^(convierte|convierten|convertir|convirtio|convertirse|converti|convertido|vuelve|vuelven|volverse|volvio|volvi)$/,
  };
  const TURN_LINK = { en: ['into', 'to'], pt: ['em', 'num', 'numa'], es: ['en'] };
  const ART = /^(a|an|the|um|uma|o|un|una|el|la)$/;
  const TURN_NOT = new Set(
    ('me you him her it us them my your his our their this that these those face back around away left right ' +
      'up down off on over out see look go god mim voce ele ela nos eles elas isso isto aquilo ti el ella ' +
      'nosotros ellos eso esto').split(' '),
  );
  const MATERIAL = new Set(
    ('stone stones gold dust ash ashes ice glass smoke sand salt silver steel fire blood water gray grey cold ' +
      'pedra pedras po cinza cinzas gelo ouro fumaca areia sal prata aco vidro fogo sangue agua poeira ' +
      'piedra polvo ceniza cenizas hielo oro humo arena plata acero vidrio fuego sangre').split(' '),
  );
  // "turn to stone", "turned into gold", "vira pedra", "se convierte en…":
  // { from, to, hide } (word indexes) or null
  function morphPlan(words) {
    const k = words.map(key);
    for (let i = 0; i < k.length - 1; i++) {
      const lang = TURN.en.test(k[i]) ? 'en' : TURN.pt.test(k[i]) ? 'pt' : TURN.es.test(k[i]) ? 'es' : '';
      if (!lang) continue;
      const hide = [];
      let j = i + 1;
      if (TURN_LINK[lang].includes(k[j])) {
        hide.push(j++);
        if (j < k.length && ART.test(k[j])) hide.push(j++);
      } else if (!MATERIAL.has(k[j])) continue; // with no "to", only a material ("turn stone")
      if (j >= k.length || !k[j] || TURN_NOT.has(k[j])) continue;
      hide.push(j);
      return { from: i, to: j, hide };
    }
    return null;
  }
  // Word sequences (in the loose form; '*' = any word) → the effect their
  // words take, and which of them take it ('all' or the last one)
  const PHRASES = [
    [['fall|falls|falling|fell|fallen', 'apart'], 'scatter', 'all'],
    [['fall|falling|fell', 'to', 'pieces'], 'scatter', 'all'],
    [['light|lights|lit|lighting', 'up'], 'lightup', 'last'],
    [['black', 'and', 'white'], 'bw', 'first'],
    [['preto', 'e', 'branco'], 'bw', 'first'],
    [['blanco', 'y', 'negro'], 'bw', 'first'],
    [['noir', 'et', 'blanc'], 'bw', 'first'],
    [['bianco', 'e', 'nero'], 'bw', 'first'],
    [['schwarz', 'und', 'weiß'], 'bw', 'first'],
    [['черно', 'белый|белое|белые'], 'bw', 'first'],
    [['slow', 'motion'], 'slow', 'first'],
    [['camera|câmera|cámara', 'lenta'], 'slow', 'first'],
    [['ralenti|rallentatore|zeitlupe'], 'slow', 'first'],
    [['turn|turns|turned|turning', 'around'], 'turnaround', 'last'],
    [['dar|dá|da|deu|dou|dando', 'a|la', 'volta|vuelta'], 'turnaround', 'last'],
    [['over', 'and', 'over'], 'overover', 'last'],
    [['de', 'novo', 'e', 'de', 'novo'], 'overover', 'last'],
    [['encore', 'et', 'encore'], 'overover', 'last'],
    [['ancora', 'e', 'ancora'], 'overover', 'last'],
    [['immer', 'wieder'], 'overover', 'last'],
    [['снова', 'и', 'снова'], 'overover', 'last'],
    [['pôr|por', 'do', 'sol'], 'sunset', 'all'],
    [['puesta', 'de|del', 'sol'], 'sunset', 'all'],
    [['coucher', 'de|du', 'soleil'], 'sunset', 'all'],
    [['golden', 'hour'], 'sunset', 'all'],
    [['hora', 'dourada'], 'sunset', 'all'],
    [['city', 'lights'], 'city', 'all'],
    [['luzes', 'da', 'cidade'], 'city', 'all'],
    [['luces', 'de', 'la', 'ciudad'], 'city', 'all'],
    [['northern|southern', 'lights'], 'aurora', 'all'],
    [['aurora', 'boreal|austral'], 'aurora', 'all'],
    [['aurore', 'boréale|australe'], 'aurora', 'all'],
    [['северное', 'сияние'], 'aurora', 'all'],
    [['upside', 'down'], 'upside', 'all'],
    [['de', 'cabeça|cabeca', 'para|pra', 'baixo'], 'upside', 'all'],
    [['вверх', 'ногами'], 'upside', 'all'],
    [['逆さま'], 'upside', 'all'],
    [['to|the', 'right'], 'right', 'last'],
    [['pra|para|a|à', 'direita'], 'right', 'last'],
    [['a', 'la', 'derecha'], 'right', 'last'],
    [['à|a', 'droite|destra'], 'right', 'last'],
    [['nach', 'rechts'], 'right', 'last'],
    [['ao', 'contrário|contrario'], 'backwards', 'last'],
    [['al', 'revés|reves'], 'backwards', 'last'],
    [['de', 'novo|nuevo'], 'again', 'last'],
    [['outra|otra', 'vez'], 'again', 'last'],
    [['pra|para', 'sempre|siempre'], 'infinite', 'last'],
  ].map(([seq, kind, who]) => [seq.map((s) => new Set(s.split('|').map(key))), kind, who]);
  // Words of the song title worth noticing (not the little ones)
  const FILLER = new Set(
    ('the and you your for with from that this are was not but all out his her its our they them feat ' +
      'que com por para uma dos das nos nas não mas pra los las del con sin les des une pour avec dans ' +
      'che con per una der die das und mit den').split(' '),
  );
  // marks[i]: the effect phrase i takes; title[i]: word i is in the song title;
  // morph: the turn → transform plan
  function phrases(words, title) {
    const k = words.map(key),
      marks = {},
      tw = {};
    for (const [seq, kind, who] of PHRASES)
      for (let i = 0; i + seq.length <= k.length; i++) {
        let ok = true;
        for (let j = 0; j < seq.length && ok; j++) ok = seq[j].has(k[i + j]);
        if (!ok) continue;
        const at = who === 'all' ? seq.map((x, j) => i + j) : [who === 'first' ? i : i + seq.length - 1];
        for (const n of at) if (!(n in marks)) marks[n] = kind;
      }
    if (title) {
      const t = new Set(
        String(title)
          .split(/\s+/)
          .map(key)
          .filter((w) => w.length >= 3 && !FILLER.has(w)),
      );
      k.forEach((w, i) => {
        if (t.has(w)) tw[i] = true;
      });
    }
    return { marks, title: tw, morph: morphPlan(words) };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------
  const RTL = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
  const rnd = (a, b) => a + Math.random() * (b - a);
  // Some entrances reveal the word through a mask (wipe, split, iris…) that
  // would cut off what comes out of it: gone once the effect starts
  function unclip(el) {
    if (getComputedStyle(el).clipPath !== 'none') el.style.clipPath = 'none';
  }
  // A word whose letters a letter-by-letter entrance split, whole again (a
  // picture or gradient in its letters is the word's own background)
  function flat(el) {
    if (el.querySelector('.l')) el.textContent = el.textContent;
  }

  // fn(el) when the word is sung (if it is still on the layer)
  function later(el, ms, fn) {
    const go = () => el.isConnected && fn(el);
    if (ms > 1) setTimeout(go, ms);
    else go();
  }
  // An animation that waits for the sung time with its first pose already on
  function anim(el, ctx, kf, o) {
    o = o || {};
    return el.animate(
      kf,
      Object.assign({ easing: 'cubic-bezier(.2,.8,.3,1)', delay: ctx.delay }, o, {
        fill: o.fill === 'forwards' ? 'both' : 'backwards',
      }),
    );
  }
  function center(el, ctx) {
    const r = el.getBoundingClientRect(),
      rb = ctx.root.getBoundingClientRect();
    return [r.left + r.width / 2 - rb.left, r.top + r.height / 2 - rb.top];
  }
  // Copies of the word's text laid exactly over it, looking just like it
  // (the effects that cut, split or repeat it); the word's own text hides
  function copies(el) {
    const cs = getComputedStyle(el),
      text = el.textContent,
      look = [cs.color, cs.webkitTextStrokeWidth + ' ' + cs.webkitTextStrokeColor, cs.textShadow];
    unclip(el);
    el.classList.add('fx-host', 'fx-hide');
    return (cls, part) => {
      const c = document.createElement('span');
      c.className = 'fx-copy ' + cls;
      c.textContent = part == null ? text : part;
      c.style.color = look[0];
      c.style.webkitTextStroke = look[1];
      c.style.textShadow = look[2];
      el.appendChild(c);
      return c;
    };
  }
  function done(el, parts, ms) {
    setTimeout(() => {
      for (const x of parts) x.remove();
      el.classList.remove('fx-hide');
    }, ms);
  }
  // A small thing that comes out of the word and goes away by itself
  function particle(el, cls, text) {
    unclip(el);
    el.classList.add('fx-host');
    const p = document.createElement('span');
    p.className = 'fx-p ' + cls;
    if (text) p.textContent = text;
    el.appendChild(p);
    return p;
  }
  function fly(p, kf, o) {
    const a = p.animate(kf, Object.assign({ easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' }, o));
    a.onfinish = () => p.remove();
    return a;
  }
  // The word's letters as their own boxes (the letter-by-letter entrances
  // already made them); none for right-to-left scripts, whose letters join
  function letters(el) {
    if (RTL.test(el.textContent)) return null;
    const ls = el.querySelectorAll(':scope > .l');
    if (ls.length) return Array.from(ls);
    const out = [],
      text = Array.from(el.textContent);
    if (text.length < 2) return null;
    el.textContent = '';
    for (const ch of text) {
      const l = document.createElement('span');
      l.className = 'l';
      l.textContent = ch;
      el.appendChild(l);
      out.push(l);
    }
    return out;
  }
  // A line drawn over the word (SVG, sized in the word's own pixels)
  function strokes(el, cls, paths, color, ms, gap, wf) {
    const NS = 'http://www.w3.org/2000/svg',
      svg = document.createElementNS(NS, 'svg'),
      fs = parseFloat(getComputedStyle(el).fontSize) || 40,
      px = fs * 0.06,
      py = fs * 0.14,
      w = el.offsetWidth + px * 2,
      h = el.offsetHeight + py * 2;
    unclip(el);
    el.classList.add('fx-host');
    svg.setAttribute('class', 'fx-x ' + cls);
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    Object.assign(svg.style, { left: -px + 'px', top: -py + 'px', width: w + 'px', height: h + 'px' });
    paths.forEach((pts, k) => {
      const l = document.createElementNS(NS, 'polyline');
      l.setAttribute('points', pts.map((p, i) => (i % 2 ? p * h : p * w)).join(' '));
      l.setAttribute('pathLength', '1');
      l.setAttribute('stroke-width', Math.max(1.5, fs * (wf || 0.07)));
      l.setAttribute('class', 'fx-line');
      l.style.stroke = color;
      svg.appendChild(l);
      l.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
        duration: ms,
        delay: k * (gap || ms),
        easing: 'cubic-bezier(.6,0,.3,1)',
        fill: 'both',
      });
    });
    el.appendChild(svg);
    return svg;
  }

  // ---------------------------------------------------------------------------
  // Pictures in the letters (sky, space, fire, ocean…): the word's own
  // background, clipped to its letters, so it moves, turns and zooms with the
  // word. The picture is shown smaller than the word's box allows (a wide
  // piece fits in a short word), from a random spot each time.
  // Each picture is painted once (original art, nothing from outside), ahead
  // of time when the song's lyrics arrive (prepare). A photo of the same name
  // in the wallpaper's img/ folder (img/fire.jpg, .png or .webp) takes its
  // place: img/sky.jpg is one.
  // ---------------------------------------------------------------------------
  const base = (() => {
    try {
      return new URL('../', document.currentScript.src).href;
    } catch (e) {
      return '';
    }
  })();
  const TEXTURES = [
    'sky', 'space', 'fire', 'ocean', 'lava', 'gold', 'stone', 'ice', 'forest', 'flowers',
    'sunset', 'storm', 'city', 'aurora', 'desert', 'glitter', 'metal', 'matrix', 'blood', 'cloud',
  ];
  const IS_TEX = new Set(TEXTURES);
  // How many word heights tall the picture is shown
  const TEX_SIZE = 2.4;
  const PW = 800,
    PH = 500;

  // The photos: kind → { url, aspect } when found, null when not, 'wait'
  // while looking (once per kind)
  const PHOTO = {};
  function probe(kind) {
    if (kind in PHOTO) return;
    PHOTO[kind] = 'wait';
    const exts = ['jpg', 'png', 'webp'];
    const next = (i) => {
      if (i >= exts.length) {
        PHOTO[kind] = null;
        return;
      }
      const url = base + 'img/' + kind + '.' + exts[i],
        im = new Image();
      im.onload = () => (PHOTO[kind] = { url, aspect: im.naturalWidth / im.naturalHeight || 1.6 });
      im.onerror = () => next(i + 1);
      im.src = url;
    };
    next(0);
  }

  // Painting helpers (x: the 2D context, PW × PH)
  function fill(x, stops, x0, y0, x1, y1, box) {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    x.fillStyle = g;
    x.fillRect(...(box || [0, 0, PW, PH]));
  }
  function blob(x, px, py, r, rgb, a) {
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(' + rgb + ',' + a + ')');
    g.addColorStop(1, 'rgba(' + rgb + ',0)');
    x.fillStyle = g;
    x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  // n soft blobs of the colors, radius r0–r1, opacity a0–a1, in the box
  function blobs(x, n, cols, r0, r1, a0, a1, box) {
    const [bx, by, bw, bh] = box || [0, 0, PW, PH];
    for (let i = 0; i < n; i++)
      blob(x, bx + Math.random() * bw, by + Math.random() * bh, rnd(r0, r1), cols[i % cols.length], rnd(a0, a1).toFixed(2));
  }
  function dots(x, n, cols, s0, s1, box) {
    const [bx, by, bw, bh] = box || [0, 0, PW, PH];
    for (let i = 0; i < n; i++) {
      const s = rnd(s0, s1);
      x.fillStyle = cols[i % cols.length];
      x.fillRect(bx + Math.random() * bw, by + Math.random() * bh, s, s);
    }
  }
  // Glints: a bright core with a soft halo (and a cross for the big ones)
  function glints(x, n, r0, r1, rgb) {
    for (let i = 0; i < n; i++) {
      const px = Math.random() * PW,
        py = Math.random() * PH,
        r = rnd(r0, r1);
      blob(x, px, py, r, '255,255,255', 1);
      blob(x, px, py, r * 2.2, rgb || '200,220,255', 0.45);
      if (r > 6) {
        x.strokeStyle = 'rgba(255,255,255,.7)';
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(px - r * 3, py);
        x.lineTo(px + r * 3, py);
        x.moveTo(px, py - r * 3);
        x.lineTo(px, py + r * 3);
        x.stroke();
      }
    }
  }
  // Fine noise over the whole picture
  function grain(x, amt) {
    const d = x.getImageData(0, 0, PW, PH),
      p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const n = (Math.random() - 0.5) * amt;
      p[i] += n;
      p[i + 1] += n;
      p[i + 2] += n;
    }
    x.putImageData(d, 0, 0);
  }
  // A jagged line from (x0, y0) going down, for cracks and bolts
  function jag(x, x0, y0, len, step, spread) {
    x.beginPath();
    x.moveTo(x0, y0);
    let px = x0,
      py = y0;
    while (py < y0 + len) {
      px += rnd(-spread, spread);
      py += rnd(step * 0.5, step);
      x.lineTo(px, py);
    }
    x.stroke();
  }
  // Wavy lines across the picture
  function waves(x, n, rgba, w0, w1, amp, box) {
    const [bx, by, bw, bh] = box || [0, 0, PW, PH];
    for (let i = 0; i < n; i++) {
      const y0 = by + Math.random() * bh,
        f = rnd(0.008, 0.03),
        ph = Math.random() * 7,
        a = rnd(amp * 0.4, amp);
      x.strokeStyle = rgba;
      x.lineWidth = rnd(w0, w1);
      x.beginPath();
      for (let px = bx - 10; px <= bx + bw + 10; px += 8) x.lineTo(px, y0 + Math.sin(px * f + ph) * a);
      x.stroke();
    }
  }
  function clouds(x, n, a0, a1, box) {
    const [bx, by, bw, bh] = box || [0, 0, PW, PH];
    for (let i = 0; i < n; i++) {
      const cx = bx + Math.random() * bw,
        cy = by + Math.random() * bh,
        s = rnd(40, 110);
      blob(x, cx, cy + s * 0.35, s * 1.3, '120,150,190', (a0 * 0.35).toFixed(2));
      for (let k = 0; k < 7; k++) blob(x, cx + rnd(-s, s), cy + rnd(-s * 0.35, s * 0.25), s * rnd(0.45, 0.8), '255,255,255', rnd(a0, a1).toFixed(2));
    }
  }

  const PAINT = {
    sky(x) {
      fill(x, ['#3d8fe0', '#6fb4f2', '#b4dcff'], 0, 0, 0, PH);
      clouds(x, 9, 0.35, 0.6);
    },
    cloud(x) {
      fill(x, ['#8fbfe8', '#c4e0f7'], 0, 0, 0, PH);
      clouds(x, 22, 0.45, 0.75);
      grain(x, 6);
    },
    space(x) {
      fill(x, ['#22125a', '#151552', '#0c245e'], 0, 0, PW, PH);
      x.globalCompositeOperation = 'lighter';
      blobs(x, 56, ['150,70,255', '60,130,255', '255,80,190', '60,220,255', '255,130,90'], 0.08 * PW, 0.26 * PW, 0.1, 0.24);
      dots(x, 1600, ['rgba(255,255,255,.9)', 'rgba(255,255,255,.5)', 'rgba(200,220,255,.7)'], 0.6, 2);
      glints(x, 30, 2, 8);
    },
    fire(x) {
      fill(x, ['#b81400', '#ff5a00', '#ffb020', '#fff0a0'], 0, 0, 0, PH);
      x.globalCompositeOperation = 'lighter';
      // flame tongues: tall soft shapes rising from the bottom
      for (let i = 0; i < 70; i++) {
        const px = Math.random() * PW,
          py = rnd(PH * 0.3, PH * 1.05),
          r = rnd(50, 140);
        x.save();
        x.translate(px, py);
        x.scale(0.32, 1);
        blob(x, 0, 0, r, i % 3 ? '255,150,20' : '255,230,90', rnd(0.15, 0.35).toFixed(2));
        x.restore();
      }
      x.globalCompositeOperation = 'source-over';
      blobs(x, 14, ['120,10,0'], 60, 140, 0.25, 0.45, [0, -60, PW, PH * 0.35]);
      dots(x, 160, ['rgba(255,230,120,.9)', 'rgba(255,170,60,.8)'], 1, 3);
    },
    ocean(x) {
      fill(x, ['#6fdcff', '#1d8ce0', '#0b4596'], 0, 0, 0, PH);
      blobs(x, 30, ['40,200,220', '20,90,200', '120,230,255'], 60, 180, 0.15, 0.3);
      x.globalCompositeOperation = 'lighter';
      waves(x, 70, 'rgba(255,255,255,.16)', 1, 3, 10);
      waves(x, 25, 'rgba(200,250,255,.3)', 1, 2, 6, [0, 0, PW, PH * 0.4]);
      x.globalCompositeOperation = 'source-over';
      dots(x, 300, ['rgba(255,255,255,.7)'], 1, 2.5, [0, 0, PW, PH * 0.5]);
    },
    lava(x) {
      fill(x, ['#ffd23a', '#ff7a00', '#ff4400'], 0, 0, PW, PH);
      blobs(x, 30, ['255,240,140', '255,120,0'], 40, 120, 0.3, 0.6);
      // dark crust broken into plates, molten rock glowing in the cracks
      x.shadowColor = 'rgba(255,140,0,1)';
      x.shadowBlur = 10;
      const step = 66;
      for (let gy = -step; gy < PH + step; gy += step * 0.86)
        for (let gx = -step; gx < PW + step; gx += step) {
          if (Math.random() < 0.1) continue;
          const cx = gx + rnd(-18, 18) + (Math.round(gy / step) % 2) * step * 0.5,
            cy = gy + rnd(-16, 16),
            n = 8;
          x.fillStyle = ['#5c1d0a', '#70260d', '#4a1607'][Math.floor(Math.random() * 3)];
          x.beginPath();
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2,
              rr = step * rnd(0.5, 0.64);
            x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.85);
          }
          x.fill();
        }
      x.shadowBlur = 0;
      x.globalCompositeOperation = 'lighter';
      blobs(x, 16, ['255,120,0'], 30, 90, 0.15, 0.3);
      x.globalCompositeOperation = 'source-over';
      grain(x, 16);
    },
    gold(x) {
      fill(x, ['#fff2b5', '#ffd043', '#b07400', '#f2c13a', '#fff0b0'], 0, 0, PW * 0.3, PH);
      for (let i = 0; i < 500; i++) {
        x.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,230,.14)' : 'rgba(110,60,0,.1)';
        x.lineWidth = rnd(0.5, 2);
        const y = Math.random() * PH;
        x.beginPath();
        x.moveTo(0, y);
        x.lineTo(PW, y + rnd(-6, 6));
        x.stroke();
      }
      x.globalCompositeOperation = 'source-over';
      grain(x, 14);
      glints(x, 10, 2, 6, '255,220,120');
    },
    stone(x) {
      fill(x, ['#a19e98', '#7c7974', '#94918b'], 0, 0, PW, PH);
      blobs(x, 40, ['60,58,55', '200,196,188', '140,120,100'], 40, 120, 0.12, 0.3);
      dots(x, 7000, ['rgba(40,38,36,.7)', 'rgba(225,220,210,.7)', 'rgba(150,120,95,.6)', 'rgba(90,88,84,.6)'], 1, 3.5);
      x.strokeStyle = 'rgba(40,36,32,.45)';
      x.lineWidth = 1.5;
      for (let i = 0; i < 6; i++) jag(x, Math.random() * PW, rnd(-50, PH * 0.5), rnd(120, 300), 20, 14);
      grain(x, 30);
    },
    ice(x) {
      fill(x, ['#f2fdff', '#a8e2ff', '#5fb0ee'], 0, 0, PW, PH);
      // facets
      for (let i = 0; i < 70; i++) {
        const cx = Math.random() * PW,
          cy = Math.random() * PH,
          r = rnd(40, 120);
        x.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.18)' : 'rgba(40,120,200,.12)';
        x.beginPath();
        for (let k = 0; k < 3; k++) x.lineTo(cx + rnd(-r, r), cy + rnd(-r, r));
        x.fill();
      }
      x.strokeStyle = 'rgba(255,255,255,.75)';
      x.lineWidth = 1.2;
      for (let i = 0; i < 9; i++) jag(x, Math.random() * PW, rnd(-50, PH * 0.6), rnd(100, 260), 18, 16);
      dots(x, 700, ['rgba(255,255,255,.85)'], 0.8, 2.2);
      grain(x, 8);
    },
    forest(x) {
      fill(x, ['#1d5a26', '#2f7f30', '#174a20'], 0, 0, 0, PH);
      const G = ['46,139,58', '87,176,74', '143,209,106', '29,94,42', '200,230,120'];
      for (let i = 0; i < 1500; i++) {
        const px = Math.random() * PW,
          py = Math.random() * PH,
          s = rnd(5, 16);
        x.save();
        x.translate(px, py);
        x.rotate(Math.random() * Math.PI);
        x.fillStyle = 'rgba(' + G[i % G.length] + ',' + rnd(0.5, 0.95).toFixed(2) + ')';
        x.beginPath();
        x.ellipse(0, 0, s, s * 0.45, 0, 0, Math.PI * 2);
        x.fill();
        x.restore();
      }
      x.globalCompositeOperation = 'lighter';
      blobs(x, 18, ['255,240,150'], 20, 70, 0.12, 0.3);
      for (let i = 0; i < 5; i++) {
        const px = rnd(0, PW),
          g = x.createLinearGradient(px, 0, px + 200, PH);
        g.addColorStop(0, 'rgba(255,250,200,.18)');
        g.addColorStop(1, 'rgba(255,250,200,0)');
        x.fillStyle = g;
        x.beginPath();
        x.moveTo(px, 0);
        x.lineTo(px + 60, 0);
        x.lineTo(px + 260, PH);
        x.lineTo(px + 140, PH);
        x.fill();
      }
    },
    flowers(x) {
      fill(x, ['#4f9a42', '#78c25c', '#3d8236'], 0, 0, PW, PH);
      blobs(x, 30, ['30,90,30', '160,220,110'], 30, 90, 0.2, 0.4);
      const P = ['#ff7ab0', '#ffffff', '#ffd84d', '#c38bff', '#ff4f5e', '#ffb3d1'];
      for (let i = 0; i < 230; i++) {
        const cx = Math.random() * PW,
          cy = Math.random() * PH,
          r = rnd(5, 15),
          rot = Math.random() * 6;
        x.fillStyle = P[i % P.length];
        for (let k = 0; k < 5; k++) {
          const a = rot + (k / 5) * Math.PI * 2;
          x.beginPath();
          x.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.75, r * 0.5, a, 0, Math.PI * 2);
          x.fill();
        }
        x.fillStyle = i % 4 ? '#ffd23a' : '#7a4a10';
        x.beginPath();
        x.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
        x.fill();
      }
    },
    sunset(x) {
      fill(x, ['#4a2382', '#c4508a', '#ff8a5c', '#ffd36b'], 0, 0, 0, PH * 0.78);
      blob(x, PW * 0.5, PH * 0.74, 260, '255,220,140', 0.8);
      blob(x, PW * 0.5, PH * 0.74, 70, '255,250,220', 1);
      // long soft clouds lit from below
      for (let i = 0; i < 26; i++) {
        x.save();
        x.translate(Math.random() * PW, rnd(PH * 0.08, PH * 0.6));
        x.scale(1, 0.16);
        blob(x, 0, 0, rnd(80, 200), i % 2 ? '255,150,170' : '120,60,140', rnd(0.25, 0.5).toFixed(2));
        x.restore();
      }
      fill(x, ['#ffcf73', '#c4508a'], 0, PH * 0.78, 0, PH, [0, PH * 0.78, PW, PH * 0.22]);
      x.fillStyle = 'rgba(80,30,90,.55)';
      x.fillRect(0, PH * 0.78, PW, PH * 0.22);
      x.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 30; i++) {
        x.fillStyle = 'rgba(255,220,150,' + rnd(0.2, 0.6).toFixed(2) + ')';
        const w = rnd(30, 120) * (1 - i / 40);
        x.fillRect(PW * 0.5 - w / 2 + rnd(-10, 10), PH * 0.79 + i * 3.4, w, 2);
      }
    },
    storm(x) {
      fill(x, ['#8494ab', '#56637a', '#6b7a90'], 0, 0, 0, PH);
      blobs(x, 60, ['170,182,200', '100,112,132', '210,218,230'], 40, 120, 0.25, 0.5);
      x.strokeStyle = 'rgba(210,225,255,.25)';
      x.lineWidth = 1;
      for (let i = 0; i < 260; i++) {
        const px = Math.random() * PW,
          py = Math.random() * PH;
        x.beginPath();
        x.moveTo(px, py);
        x.lineTo(px - 5, py + 22);
        x.stroke();
      }
      x.shadowColor = 'rgba(150,190,255,1)';
      x.shadowBlur = 16;
      x.strokeStyle = '#f2f6ff';
      for (let i = 0; i < 4; i++) {
        x.lineWidth = rnd(2, 4);
        jag(x, rnd(PW * 0.1, PW * 0.9), -10, rnd(PH * 0.5, PH), 26, 22);
      }
      x.shadowBlur = 0;
    },
    city(x) {
      // Buildings side by side at dusk, their windows lit, and the cars' light
      // trails on the street below: lit windows show wherever the letters
      // cut the picture (so it reads as a city, not as stars)
      fill(x, ['#4a5cc0', '#9a6ac8', '#ff94a8'], 0, 0, 0, PH * 0.4);
      const FACES = [
          ['#8a98e6', '#9c8ce0', '#7ea2e2'],
          ['#6676cc', '#7a68c8', '#5f86c6'],
        ],
        WIN = ['255,220,120', '255,244,200', '255,186,96', '190,240,255'];
      for (let layer = 0; layer < 2; layer++) {
        let bx = -rnd(0, 40);
        while (bx < PW) {
          const bw = rnd(55, 130),
            top = layer ? rnd(PH * 0.16, PH * 0.42) : rnd(PH * 0.02, PH * 0.2),
            ww = rnd(5, 8),
            wh = rnd(7, 11),
            gx = ww + rnd(4, 7),
            gy = wh + rnd(5, 8),
            lit = rnd(0.45, 0.8);
          x.fillStyle = FACES[layer][Math.floor(Math.random() * 3)];
          x.fillRect(bx, top, bw, PH - top);
          x.fillStyle = 'rgba(255,255,255,.08)';
          x.fillRect(bx, top, 3, PH - top);
          for (let wy = top + 8; wy < PH * 0.84; wy += gy)
            for (let wx = bx + 7; wx + ww < bx + bw - 5; wx += gx)
              if (Math.random() < lit) {
                x.fillStyle = 'rgba(' + WIN[Math.floor(Math.random() * WIN.length)] + ',' + rnd(0.75, 1).toFixed(2) + ')';
                x.fillRect(wx, wy, ww, wh);
              }
          bx += bw + (layer ? rnd(0, 12) : rnd(-25, 0));
        }
      }
      // the street: lamps, then the head and tail lights streaking past
      fill(x, ['#46509a', '#343c80'], 0, PH * 0.84, 0, PH, [0, PH * 0.84, PW, PH * 0.16]);
      x.globalCompositeOperation = 'lighter';
      for (let lx = rnd(0, 60); lx < PW; lx += rnd(70, 120)) blob(x, lx, PH * 0.84, 34, '255,190,110', 0.55);
      x.lineCap = 'round';
      for (let i = 0; i < 22; i++) {
        const y = rnd(PH * 0.87, PH * 0.98),
          x0 = rnd(-100, PW),
          len = rnd(120, 420),
          c = i % 2 ? '255,70,80' : '255,240,205',
          g = x.createLinearGradient(x0, 0, x0 + len, 0);
        g.addColorStop(0, 'rgba(' + c + ',0)');
        g.addColorStop(0.5, 'rgba(' + c + ',.9)');
        g.addColorStop(1, 'rgba(' + c + ',0)');
        x.strokeStyle = g;
        x.lineWidth = rnd(2, 4.5);
        x.beginPath();
        x.moveTo(x0, y);
        x.lineTo(x0 + len, y + rnd(-3, 3));
        x.stroke();
      }
    },
    aurora(x) {
      fill(x, ['#0d2c52', '#0e3d55', '#0a2240'], 0, 0, 0, PH);
      dots(x, 300, ['rgba(255,255,255,.8)'], 0.6, 1.8);
      x.globalCompositeOperation = 'lighter';
      const C = [
        ['61,255,160', '120,255,220'],
        ['80,220,255', '61,255,160'],
        ['190,110,255', '61,255,160'],
      ];
      for (let b = 0; b < 7; b++) {
        const y0 = rnd(PH * 0.3, PH * 1.05),
          f = rnd(0.004, 0.012),
          ph = Math.random() * 7,
          amp = rnd(30, 70),
          hgt = rnd(220, 380),
          [c0, c1] = C[b % C.length];
        for (let px = 0; px < PW; px += 4) {
          const y = y0 + Math.sin(px * f + ph) * amp,
            g = x.createLinearGradient(0, y - hgt, 0, y);
          g.addColorStop(0, 'rgba(' + c1 + ',0)');
          g.addColorStop(0.7, 'rgba(' + c0 + ',' + rnd(0.14, 0.26).toFixed(2) + ')');
          g.addColorStop(1, 'rgba(' + c0 + ',0)');
          x.fillStyle = g;
          x.fillRect(px, y - hgt, 4, hgt);
        }
      }
    },
    desert(x) {
      fill(x, ['#ffd08a', '#f0a456', '#d4823a'], 0, 0, 0, PH);
      // dunes: light crests over shaded slopes
      for (let i = 0; i < 7; i++) {
        const y0 = (i / 7) * PH + rnd(-20, 30),
          f = rnd(0.004, 0.009),
          ph = Math.random() * 7,
          amp = rnd(20, 45);
        x.fillStyle = i % 2 ? 'rgba(160,80,30,.28)' : 'rgba(255,225,170,.3)';
        x.beginPath();
        x.moveTo(0, PH);
        for (let px = 0; px <= PW; px += 10) x.lineTo(px, y0 + Math.sin(px * f + ph) * amp);
        x.lineTo(PW, PH);
        x.fill();
      }
      waves(x, 110, 'rgba(140,70,20,.18)', 1, 2, 4);
      grain(x, 16);
    },
    glitter(x) {
      fill(x, ['#ff7ac8', '#b06cff', '#ffd36b', '#ff7ac8'], 0, 0, PW, PH);
      blobs(x, 30, ['255,255,255', '255,120,200', '120,200,255'], 40, 120, 0.15, 0.3);
      dots(x, 12000, ['rgba(255,255,255,.95)', 'rgba(255,230,120,.95)', 'rgba(255,120,210,.9)', 'rgba(140,230,255,.9)', 'rgba(120,40,160,.6)'], 1, 3);
      glints(x, 60, 2, 7, '255,230,250');
    },
    metal(x) {
      fill(x, ['#e8ecf2', '#9aa3b0', '#d6dbe3', '#7d8693', '#eef1f5'], 0, 0, 0, PH);
      for (let i = 0; i < 2600; i++) {
        x.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.1)' : 'rgba(30,40,55,.08)';
        x.lineWidth = rnd(0.5, 1.5);
        const y = Math.random() * PH,
          px = Math.random() * PW;
        x.beginPath();
        x.moveTo(px - rnd(80, 300), y);
        x.lineTo(px + rnd(80, 300), y);
        x.stroke();
      }
      grain(x, 12);
    },
    matrix(x) {
      fill(x, ['#0e5a30', '#14723a', '#0c4f2a'], 0, 0, 0, PH);
      const G = '01アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン0123456789ABCDEFZ:=*+<>';
      const fs = 18;
      x.font = 'bold ' + fs + 'px monospace';
      x.textBaseline = 'top';
      for (let col = 0; col * fs < PW; col++)
        for (let t = 0; t < 3; t++) {
          const len = Math.floor(rnd(8, 26)),
            y0 = Math.floor(rnd(-10, PH / fs)) * fs;
          for (let k = 0; k < len; k++) {
            const a = k === len - 1 ? 1 : 0.25 + (k / len) * 0.6;
            x.fillStyle = k === len - 1 ? 'rgba(230,255,235,1)' : 'rgba(110,255,150,' + a.toFixed(2) + ')';
            x.fillText(G[Math.floor(Math.random() * G.length)], col * fs, y0 + k * fs);
          }
        }
      x.globalCompositeOperation = 'lighter';
      blobs(x, 20, ['40,200,90'], 60, 160, 0.06, 0.14);
    },
    blood(x) {
      fill(x, ['#a8001a', '#d0101e', '#7a0010'], 0, 0, PW, PH);
      blobs(x, 40, ['90,0,10', '230,40,50'], 40, 130, 0.2, 0.45);
      // drips from the top
      for (let i = 0; i < 40; i++) {
        const px = Math.random() * PW,
          len = rnd(60, 260),
          w = rnd(6, 16);
        x.fillStyle = 'rgba(110,0,12,.55)';
        x.fillRect(px - w / 2, 0, w, len);
        x.beginPath();
        x.arc(px, len, w * 0.75, 0, Math.PI * 2);
        x.fill();
      }
      x.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 26; i++) {
        x.save();
        x.translate(Math.random() * PW, Math.random() * PH);
        x.rotate(rnd(-0.6, 0.6));
        x.scale(1, 0.35);
        blob(x, 0, 0, rnd(20, 60), '255,140,140', rnd(0.15, 0.3).toFixed(2));
        x.restore();
      }
    },
  };
  const PAINTED = {};
  // The painted picture of a texture: a JPEG as a blob: URL (a data: URL
  // where blobs fail, '' without a canvas)
  function paint(kind) {
    if (PAINTED[kind] == null) {
      try {
        const c = document.createElement('canvas');
        c.width = PW;
        c.height = PH;
        const x = c.getContext('2d');
        PAINT[kind](x);
        PAINTED[kind] = blobUrl(c.toDataURL('image/jpeg', 0.88));
      } catch (e) {
        PAINTED[kind] = '';
      }
    }
    return PAINTED[kind];
  }
  // A short blob: URL in place of the data: one, so the words' styles carry a
  // few characters instead of ~160 KB (each style change got slower with it)
  function blobUrl(data) {
    try {
      const bin = atob(data.slice(data.indexOf(',') + 1)),
        a = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([a], { type: 'image/jpeg' }));
    } catch (e) {
      return data;
    }
  }
  const photoOf = (kind) => (PHOTO[kind] && PHOTO[kind] !== 'wait' ? PHOTO[kind] : null);
  const ready = (kind) => !!(photoOf(kind) || PAINTED[kind]);

  // The painters run in a worker on an OffscreenCanvas where they can, so a
  // picture never stalls a frame on a slow PC (the worker is built from the
  // painters' own code above). Without one, the page paints them itself in
  // idle moments.
  let painter = null; // the worker, false where there is none
  const WAITING = new Set(); // kinds the worker is painting
  function worker() {
    if (painter !== null) return painter;
    painter = false;
    try {
      if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined' || !window.Blob) return false;
      const fns = [fill, blob, blobs, dots, glints, grain, jag, waves, clouds].map(String),
        paints = Object.keys(PAINT).map((k) => {
          const f = String(PAINT[k]);
          return JSON.stringify(k) + ': ' + (f.startsWith(k + '(') ? 'function ' + f : f);
        }),
        src = [
          'const PW = ' + PW + ', PH = ' + PH + ', rnd = ' + String(rnd) + ';',
          ...fns,
          'const PAINT = {' + paints.join(',\n') + '};',
          'onmessage = (e) => {',
          '  const kind = e.data, no = () => postMessage({ kind: kind });',
          '  try {',
          '    const c = new OffscreenCanvas(PW, PH);',
          '    PAINT[kind](c.getContext("2d"));',
          '    c.convertToBlob({ type: "image/jpeg", quality: 0.88 }).then((b) => postMessage({ kind: kind, b: b }), no);',
          '  } catch (err) { no(); }',
          '};',
        ].join('\n'),
        w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.onmessage = (e) => {
        const kind = e.data && e.data.kind,
          b = e.data && e.data.b;
        WAITING.delete(kind);
        if (PAINTED[kind] != null) return;
        if (b) PAINTED[kind] = URL.createObjectURL(b);
        else queue(kind); // the worker could not: painted here
      };
      w.onerror = (e) => {
        if (e && e.preventDefault) e.preventDefault();
        painter = false;
        for (const k of WAITING) queue(k);
        WAITING.clear();
      };
      painter = w;
    } catch (e) {
      painter = false;
    }
    return painter;
  }

  // The textures a song uses, painted (and their photos looked for) ahead of
  // time, so none is painted in the middle of a frame. lines: each line's
  // words
  const QUEUE = [];
  let busy = false;
  function prepare(lines) {
    const want = new Set();
    for (const words of lines || []) {
      if (!words || !words.length) continue;
      const ph = phrases(words, '');
      words.forEach((w, i) => {
        const k = ph.marks[i] || kindOf(w);
        if (IS_TEX.has(k)) want.add(k);
      });
      if (ph.morph) {
        const k = kindOf(words[ph.morph.to]);
        if (IS_TEX.has(k)) want.add(k);
      }
    }
    for (const k of want) {
      probe(k);
      if (PAINTED[k] || WAITING.has(k)) continue;
      const w = worker();
      if (w) {
        WAITING.add(k);
        w.postMessage(k);
      } else queue(k);
    }
  }
  // painted on this page, one per idle moment
  function queue(k) {
    if (!QUEUE.includes(k)) QUEUE.push(k);
    idle();
  }
  function idle() {
    if (busy || !QUEUE.length) return;
    busy = true;
    const ric = window.requestIdleCallback || ((f) => setTimeout(f, 60));
    ric(
      () => {
        busy = false;
        const k = QUEUE.shift();
        if (k && !photoOf(k)) paint(k);
        idle();
      },
      { timeout: 1500 },
    );
  }

  // The picture in the word's letters. shine: a light swept across it once
  // (gold, metal), as a layer on top. Returns the picture's position
  function texture(el, kind, shine) {
    probe(kind);
    const ph = photoOf(kind),
      layers = ph
        ? [ph.url]
        : PHOTO[kind] === 'wait'
          ? [base + 'img/' + kind + '.jpg', paint(kind)]
          : [paint(kind)],
      aspect = ph ? ph.aspect : PW / PH;
    flat(el);
    el.classList.add('fx-tex', 'fx-tex-' + kind);
    // TEX_SIZE word heights tall (an inline word's box is about 1.44em with
    // its padding), or as wide as the word when the word is wider: CSS works
    // it out, so nothing is measured (a measure would cost a layout pass)
    const size = 'max(100%, ' + (TEX_SIZE * aspect * 1.44).toFixed(2) + 'em) auto',
      pos = Math.round(rnd(0, 100)) + '% ' + Math.round(rnd(10, 90)) + '%',
      imgs = layers.filter(Boolean).map((u) => 'url("' + u + '")'),
      sizes = imgs.map(() => size),
      poss = imgs.map(() => pos);
    if (shine) {
      imgs.unshift('linear-gradient(105deg, transparent 42%, ' + shine + ' 50%, transparent 58%)');
      sizes.unshift('300% 100%');
      poss.unshift('100% 0');
    }
    el.style.backgroundImage = imgs.join(', ');
    el.style.backgroundSize = 'cover'; // where max() is not understood
    el.style.backgroundSize = sizes.join(', ');
    el.style.backgroundPosition = poss.join(', ');
    return poss;
  }
  // The shine of texture(…, shine) sweeps across once, when the word is sung
  function sweep(el, ctx, poss) {
    const rest = poss.slice(1).join(', ');
    el.animate([{ backgroundPosition: '100% 0, ' + rest }, { backgroundPosition: '0 0, ' + rest }], {
      duration: 1200,
      delay: ctx.delay,
      easing: 'ease-in-out',
    });
  }

  // ---------------------------------------------------------------------------
  // Over the whole layer (rain, snow, night, sun, lightning): transform and
  // opacity animations only
  // ---------------------------------------------------------------------------
  const TILE = {};
  // A small repeating picture of rain streaks or snowflakes, painted once
  function tile(which) {
    if (TILE[which]) return TILE[which];
    const c = document.createElement('canvas'),
      s = (c.width = c.height = 256),
      x = c.getContext('2d');
    if (which === 'rain') {
      x.strokeStyle = 'rgba(200,220,255,0.55)';
      x.lineCap = 'round';
      for (let i = 0; i < 46; i++) {
        const px = Math.random() * s,
          py = Math.random() * s,
          len = rnd(14, 34);
        x.lineWidth = rnd(0.8, 1.6);
        x.globalAlpha = rnd(0.3, 0.9);
        for (const dx of [0, -s, s])
          for (const dy of [0, -s, s]) {
            x.beginPath();
            x.moveTo(px + dx, py + dy);
            x.lineTo(px + dx - len * 0.18, py + dy + len);
            x.stroke();
          }
      }
    } else {
      for (let i = 0; i < 70; i++) {
        const px = Math.random() * s,
          py = Math.random() * s,
          r = Math.random() ** 2 * 2.6 + 0.8,
          gr = x.createRadialGradient(px, py, 0, px, py, r * 1.8);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gr;
        x.beginPath();
        x.arc(px, py, r * 1.8, 0, Math.PI * 2);
        x.fill();
      }
    }
    TILE[which] = c.toDataURL('image/png');
    return TILE[which];
  }
  let lastBolt = -1e9;
  const SCREEN_ON = {};
  // which: 'rain' | 'snow' | 'dim' | 'warm' | 'bolt'
  function screen(which, ctx) {
    if (!ctx.screen) return;
    const now = performance.now();
    if (which === 'bolt') {
      // never full white, never often
      if (!ctx.flashes || now - lastBolt < 10000) return;
      lastBolt = now;
    } else if (SCREEN_ON[which] && SCREEN_ON[which] > now) return;
    const layer = which === 'dim' || which === 'warm' ? ctx.under : ctx.over;
    if (!layer) return;
    const e = document.createElement('div'),
      life = which === 'bolt' ? 450 : Math.min(9000, Math.max(3500, ctx.left * 1000 + 600));
    SCREEN_ON[which] = now + life;
    e.className = 'fx-ov fx-ov-' + which;
    layer.appendChild(e);
    const off = () => e.remove();
    if (which === 'bolt') {
      fly(e, [{ opacity: 0 }, { opacity: 0.3, offset: 0.12 }, { opacity: 0.04, offset: 0.35 }, { opacity: 0.22, offset: 0.5 }, { opacity: 0 }], {
        duration: life,
        delay: ctx.delay,
        easing: 'ease-out',
      });
      return;
    }
    const peak = which === 'dim' ? 0.4 : which === 'warm' ? 1 : 0.8;
    e.animate([{ opacity: 0 }, { opacity: peak, offset: 0.12 }, { opacity: peak, offset: 0.82 }, { opacity: 0 }], {
      duration: life,
      delay: ctx.delay,
      fill: 'both',
    }).onfinish = off;
    if (which === 'rain' || which === 'snow') {
      e.style.backgroundImage = 'url("' + tile(which) + '")';
      e.animate([{ translate: '0 0' }, { translate: which === 'rain' ? '-24px 256px' : '18px 256px' }], {
        duration: which === 'rain' ? 420 : 4200,
        iterations: Infinity,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // The effects
  // ---------------------------------------------------------------------------
  function play(s, ctx) {
    const el = s.el,
      R = ctx.react || 0.6,
      kind = s.mark || kindOf(s.w);
    if (s.title) {
      el.classList.add('fx-title');
      anim(el, ctx, [{ filter: 'brightness(1.8)', scale: 1.12 }, { filter: 'brightness(1)', scale: 1 }], { duration: 700 });
    }
    if (kind && kind.startsWith('color:')) return color(el, ctx, kind.slice(6));
    const A = (kf, o) => anim(el, ctx, kf, o);
    const at = (fn) => later(el, ctx.delay, fn);
    const flashHere = () => ctx.flashes && at(() => ctx.flash(...center(el, ctx)));
    switch (kind) {
      // ---- the original ones ----
      case 'fall':
        A(
          [
            { translate: '0 -.7em', rotate: '-6deg' },
            { translate: '0 .12em', rotate: '3deg', offset: 0.7 },
            { translate: '0 0', rotate: '0deg' },
          ],
          { duration: 700, easing: 'cubic-bezier(.5,0,.5,1.4)' },
        );
        return;
      case 'rise':
        A([{ translate: '0 .6em', opacity: 0.3 }, { translate: '0 -.08em', opacity: 1, offset: 0.7 }, { translate: '0 0' }], {
          duration: 1100,
        });
        return;
      case 'spin':
        A([{ rotate: '-360deg', scale: 0.6 }, { rotate: '0deg', scale: 1 }], { duration: 800 });
        return;
      case 'shake':
        A(
          [
            { translate: '0 0' },
            { translate: '-.05em .02em' },
            { translate: '.05em -.02em' },
            { translate: '-.04em 0' },
            { translate: '.04em .02em' },
            { translate: '-.02em 0' },
            { translate: '0 0' },
          ],
          { duration: 450, iterations: 2, easing: 'linear' },
        );
        return;
      case 'boom':
        A([{ scale: 2.1, opacity: 0.2 }, { scale: 0.92, opacity: 1, offset: 0.55 }, { scale: 1 }], { duration: 650 });
        flashHere();
        return;
      case 'small':
        A([{ scale: 1 }, { scale: 0.78, opacity: 0.75 }], { duration: 600, fill: 'forwards' });
        return;
      case 'big':
        A([{ scale: 1.55 }, { scale: 1 }], { duration: 700, easing: 'cubic-bezier(.2,1.4,.4,1)' });
        return;
      case 'fade':
        A([{ opacity: 1 }, { opacity: 0.35 }], { duration: Math.max(900, ctx.hold * 1000), fill: 'forwards', easing: 'ease-in' });
        return;
      case 'stretch':
        A([{ scale: '1.7 1' }, { scale: '1 1' }], { duration: Math.max(700, ctx.hold * 900), easing: 'cubic-bezier(.2,.9,.3,1)' });
        return;
      case 'pulse':
        A([{ scale: 1 }, { scale: 1.18 }, { scale: 1 }, { scale: 1.12 }, { scale: 1 }], { duration: 900, easing: 'ease-in-out' });
        return;
      // ---- light and weather ----
      case 'sun':
        el.classList.add('fx-sun');
        A([{ filter: 'brightness(1.6)', scale: 1.25 }, { filter: 'brightness(1)', scale: 1 }], { duration: 900 });
        flashHere();
        screen('warm', ctx);
        return;
      case 'light':
        el.classList.add('fx-light');
        A([{ filter: 'brightness(1.8)', scale: 1.18 }, { filter: 'brightness(1)', scale: 1 }], { duration: 800 });
        screen('warm', ctx);
        return;
      case 'lightup':
        el.classList.add('fx-light');
        A([{ filter: 'brightness(.4)' }, { filter: 'brightness(2)', offset: 0.4 }, { filter: 'brightness(1)' }], { duration: 900 });
        at(() => {
          ctx.flash(...center(el, ctx));
          if (ctx.light) ctx.light.animate([{ opacity: 0.9 }, { opacity: 0.3 }], { duration: 2200, easing: 'ease-out' });
        });
        return;
      case 'moon':
        el.classList.add('fx-moon');
        A([{ opacity: 0.2, filter: 'blur(.06em)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 1100 });
        return;
      case 'star':
        A([{ scale: 0.7 }, { scale: 1 }], { duration: 500 });
        at((e) => sparkles(e, 5));
        return;
      case 'dark':
        el.classList.add('fx-dark');
        A([{ opacity: 0 }, { opacity: 1 }], { duration: 900 });
        at(() => ctx.light && ctx.light.animate([{ opacity: 0.05 }, { opacity: 0.05, offset: 0.7 }, { opacity: 0.2 }], { duration: 2400 }));
        screen('dim', ctx);
        return;
      case 'rain':
        at(() => {
          for (let i = 0; i < 7; i++) {
            const p = particle(el, 'fx-drop');
            p.style.left = rnd(4, 92) + '%';
            p.style.top = '70%';
            fly(p, [{ translate: '0 0', opacity: 0.9 }, { translate: '0 .9em', opacity: 0 }], {
              duration: rnd(500, 800),
              delay: i * 90,
              easing: 'cubic-bezier(.5,0,1,1)',
            });
          }
        });
        screen('rain', ctx);
        return;
      case 'snow':
        el.classList.add('fx-ice');
        at(() => {
          for (let i = 0; i < 8; i++) {
            const p = particle(el, 'fx-flake');
            p.style.left = rnd(-5, 100) + '%';
            p.style.top = rnd(-60, -10) + '%';
            fly(p, [{ translate: '0 0', opacity: 0 }, { opacity: 1, offset: 0.2 }, { translate: rnd(-0.3, 0.3).toFixed(2) + 'em 1.4em', opacity: 0 }], {
              duration: rnd(1600, 2400),
              delay: i * 120,
              easing: 'linear',
            });
          }
        });
        screen('snow', ctx);
        return;
      case 'ice':
        texture(el, 'ice');
        A([{ filter: 'brightness(1.6) blur(.03em)' }, { filter: 'brightness(1) blur(0)' }], { duration: 700 });
        at(() =>
          strokes(el, 'fx-crack', [[0.18, 0.08, 0.32, 0.45, 0.26, 0.6, 0.4, 0.95], [0.32, 0.45, 0.48, 0.52]], 'rgba(235,250,255,.9)', 260, 200, 0.03),
        );
        return;
      case 'fire':
        texture(el, 'fire');
        A(
          [
            { scale: '1 1', skew: '0deg' },
            { scale: '1 1.06', skew: '-2deg' },
            { scale: '1 .97', skew: '1.5deg' },
            { scale: '1 1.04', skew: '-1deg' },
            { scale: '1 1', skew: '0deg' },
          ],
          { duration: 1100, easing: 'ease-in-out' },
        );
        return;
      case 'wind':
        A(
          [
            { translate: '-.4em 0', skew: '-22deg', filter: 'blur(.05em)', opacity: 0.4 },
            { translate: '.08em 0', skew: '6deg', filter: 'blur(0)', opacity: 1, offset: 0.6 },
            { translate: '0 0', skew: '0deg' },
          ],
          { duration: 900 },
        );
        return;
      case 'wave':
        perLetter(el, ctx, (l, i) => [
          [
            { translate: '0 0' },
            { translate: '0 -.22em', offset: 0.25 },
            { translate: '0 .1em', offset: 0.6 },
            { translate: '0 0' },
          ],
          { duration: 900, delay: ctx.delay + i * 70, easing: 'ease-in-out' },
        ]);
        return;
      case 'lightning':
        bolt(el, ctx, A);
        return;
      // ---- color and look ----
      case 'gold':
        sweep(el, ctx, texture(el, 'gold', 'rgba(255, 255, 235, .9)'));
        return;
      case 'metal':
        sweep(el, ctx, texture(el, 'metal', 'rgba(255, 255, 255, .95)'));
        return;
      case 'rainbow':
        flat(el);
        el.classList.add('fx-rainbow');
        el.animate([{ backgroundPosition: '0 0' }, { backgroundPosition: '200% 0' }], { duration: 1600, iterations: 2, delay: ctx.delay });
        return;
      case 'neon':
        el.classList.add('fx-neon');
        flickerOn(A);
        return;
      case 'shadow': {
        const sh = [];
        for (let i = 1; i <= 10; i++) sh.push(`${(i * 0.025).toFixed(3)}em ${(i * 0.025).toFixed(3)}em 0 rgba(0,0,0,${(0.42 - i * 0.035).toFixed(3)})`);
        el.classList.add('fx-shadow');
        el.style.setProperty('--fx-shadow', sh.join(','));
        A([{ translate: '.12em .12em' }, { translate: '0 0' }], { duration: 700 });
        return;
      }
      // ---- pictures in the letters ----
      case 'sky':
      case 'space':
      case 'lava':
      case 'forest':
      case 'flowers':
      case 'city':
      case 'aurora':
      case 'desert':
        texture(el, kind);
        return;
      case 'ocean':
        texture(el, kind);
        A([{ translate: '0 0' }, { translate: '0 -.07em' }, { translate: '0 .04em' }, { translate: '0 0' }], {
          duration: 1600,
          iterations: 2,
          easing: 'ease-in-out',
        });
        return;
      case 'stone':
        texture(el, kind);
        A([{ translate: '0 -.35em', scale: 1.08 }, { translate: '0 .03em', scale: 1, offset: 0.55 }, { translate: '0 0' }], {
          duration: 520,
          easing: 'cubic-bezier(.55,0,.6,1)',
        });
        return;
      case 'sunset':
        texture(el, kind);
        screen('warm', ctx);
        return;
      case 'storm':
        texture(el, kind);
        bolt(el, ctx, A);
        screen('rain', ctx);
        return;
      case 'glitter':
        texture(el, kind);
        at((e) => sparkles(e, 6));
        return;
      case 'matrix':
        texture(el, kind);
        flickerOn(A);
        return;
      case 'blood':
        texture(el, kind);
        at(() => {
          const p = particle(el, 'fx-blood');
          p.style.left = rnd(20, 80) + '%';
          p.style.top = '60%';
          fly(p, [{ translate: '0 0', scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, offset: 0.2 }, { translate: '0 1em', opacity: 0 }], {
            duration: 1500,
            easing: 'cubic-bezier(.6,0,1,1)',
          });
        });
        return;
      case 'cloud':
        texture(el, kind);
        A([{ translate: '0 .12em', opacity: 0.4 }, { translate: '0 -.04em', opacity: 1, offset: 0.6 }, { translate: '0 0' }], {
          duration: 1400,
          easing: 'ease-in-out',
        });
        return;
      // ---- cut, split, mark ----
      case 'half':
        at(halfFx);
        return;
      case 'door':
        at(doorFx);
        return;
      case 'switch':
        at(switchFx);
        return;
      case 'wrong':
        at(() => {
          strokes(el, 'fx-wrong', [[0.03, 0.06, 0.97, 0.94], [0.97, 0.06, 0.03, 0.94]], '#ff2b3a', 230, 210);
          el.animate([{ translate: '0 0' }, { translate: '.05em 0' }, { translate: '-.05em 0' }, { translate: '0 0' }], { duration: 260, delay: 420 });
        });
        return;
      case 'yes':
        at(() => strokes(el, 'fx-yes', [[0.12, 0.55, 0.38, 0.88, 0.9, 0.1]], '#3ee06d', 380));
        return;
      case 'break':
        at(breakFx);
        return;
      case 'cut':
        at(cutFx);
        return;
      case 'cage':
        at(() => {
          const b = particle(el, 'fx-bars');
          b.animate([{ translate: '0 -1.3em', opacity: 0 }, { translate: '0 .06em', opacity: 1, offset: 0.7 }, { translate: '0 0', opacity: 1 }], {
            duration: 520,
            easing: 'cubic-bezier(.5,0,.6,1.3)',
            fill: 'both',
          });
        });
        return;
      case 'secret': {
        const bar = particle(el, 'fx-bar');
        // (held a moment after the word is sung, so the bar is seen)
        fly(bar, [{ translate: '0 0', opacity: 1 }, { translate: '110% 0', opacity: 0 }], {
          duration: 600,
          delay: ctx.delay + 300,
          easing: 'cubic-bezier(.6,0,.3,1)',
        });
        return;
      }
      case 'glitch':
        at(glitchFx);
        return;
      case 'mirror':
        at(() => {
          const m = copies(el)('fx-mirror');
          el.classList.remove('fx-hide');
          m.animate([{ opacity: 0 }, { opacity: 0.35 }], { duration: 600, fill: 'both' });
        });
        return;
      case 'stop':
        el.classList.add('fx-stop');
        A([{ scale: 1.5, opacity: 0 }, { scale: 0.94, opacity: 1, offset: 0.5 }, { scale: 1 }], { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' });
        at(() => {
          const line = ctx.line;
          if (!line || !line.P) return;
          const a = [];
          for (const q of line.P)
            for (const x of q.cam.getAnimations())
              if (x.playState === 'running') (x.pause(), a.push(x));
          if (ctx.light) ctx.light.animate([{ opacity: 0.05 }, { opacity: 0.05, offset: 0.8 }, { opacity: 0.25 }], { duration: 1300 });
          setTimeout(() => a.forEach((x) => x.playState === 'paused' && x.play()), 1300);
        });
        return;
      // ---- echoes and copies ----
      case 'echo':
      case 'overover':
        at((e) => echoFx(e, kind === 'overover' ? 5 : 3, false));
        return;
      case 'infinite':
        at((e) => echoFx(e, 5, true));
        return;
      case 'again':
        at(stutterFx);
        return;
      // ---- motion ----
      case 'jump':
        A(
          [
            { translate: '0 0' },
            { translate: '0 -.5em', offset: 0.3, easing: 'cubic-bezier(.3,0,.6,1)' },
            { translate: '0 0', offset: 0.55, easing: 'cubic-bezier(.4,0,1,1)' },
            { translate: '0 -.18em', offset: 0.75 },
            { translate: '0 0' },
          ],
          { duration: 900, easing: 'ease-out' },
        );
        return;
      case 'dance':
        perLetter(el, ctx, (l, i) => [
          [{ translate: '0 0', rotate: '0deg' }, { translate: '0 ' + (i % 2 ? '.18em' : '-.18em'), rotate: (i % 2 ? 8 : -8) + 'deg', offset: 0.25 }, { translate: '0 ' + (i % 2 ? '-.18em' : '.18em'), offset: 0.6 }, { translate: '0 0', rotate: '0deg' }],
          { duration: 800, iterations: 2, delay: ctx.delay, easing: 'ease-in-out' },
        ]);
        return;
      case 'run':
        A([{ translate: '-1.2em 0', skew: '-14deg', filter: 'blur(.06em)', opacity: 0 }, { translate: '.06em 0', skew: '4deg', filter: 'blur(0)', opacity: 1, offset: 0.7 }, { translate: '0 0', skew: '0deg' }], {
          duration: 520,
          easing: 'cubic-bezier(.2,.9,.3,1)',
        });
        at(() => {
          for (let i = 0; i < 3; i++) {
            const p = particle(el, 'fx-speed');
            p.style.top = 25 + i * 22 + '%';
            fly(p, [{ scale: '1 1', opacity: 0.8 }, { scale: '0 1', opacity: 0 }], { duration: 420, delay: i * 50 });
          }
        });
        return;
      case 'drunk':
        A(
          [
            { rotate: '0deg', translate: '0 0' },
            { rotate: '-7deg', translate: '-.05em .03em', offset: 0.25 },
            { rotate: '6deg', translate: '.06em -.02em', offset: 0.5 },
            { rotate: '-4deg', translate: '-.03em .02em', offset: 0.75 },
            { rotate: '0deg', translate: '0 0' },
          ],
          { duration: 1700, easing: 'ease-in-out' },
        );
        return;
      case 'upside':
        A([{ rotate: '0deg' }, { rotate: '180deg' }], { duration: 700, fill: 'forwards', easing: 'cubic-bezier(.4,0,.2,1.3)' });
        return;
      case 'backwards':
        A([{ scale: '-1 1' }, { scale: '-1 1', offset: 0.35 }, { scale: '1 1' }], { duration: 900, easing: 'cubic-bezier(.5,0,.3,1)' });
        return;
      case 'left':
      case 'right':
        A([{ translate: '0 0' }, { translate: (kind === 'left' ? '-' : '') + '.45em 0' }], { duration: 700, fill: 'forwards', easing: 'cubic-bezier(.3,.8,.3,1)' });
        return;
      case 'open':
      case 'close':
      case 'together':
      case 'apart': {
        const ls = letters(el);
        if (!ls) return;
        const mid = (ls.length - 1) / 2;
        perLetter(el, ctx, (l, i) => {
          const d = (i - mid) * 0.12;
          const spread = { open: [0, d], close: [0, -d * 0.35], together: [d * 4, 0], apart: [0, d * 2] }[kind];
          return [
            [{ translate: spread[0] + 'em 0' }, { translate: spread[1] + 'em 0' }],
            { duration: kind === 'together' ? 800 : 900, delay: ctx.delay, fill: kind === 'together' ? 'backwards' : 'forwards', easing: 'cubic-bezier(.3,.8,.3,1)' },
          ];
        });
        return;
      }
      case 'scatter':
        perLetter(el, ctx, (l, i) => [
          [{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: rnd(-0.3, 0.3).toFixed(2) + 'em ' + rnd(0.8, 1.6).toFixed(2) + 'em', rotate: rnd(-70, 70).toFixed(0) + 'deg', opacity: 0 }],
          { duration: rnd(900, 1300), delay: ctx.delay + 150 + i * 60, fill: 'forwards', easing: 'cubic-bezier(.5,0,.9,.6)' },
        ]);
        return;
      case 'fly':
        A([{ translate: '-.6em .5em', rotate: '-14deg', opacity: 0 }, { translate: '.1em -.35em', rotate: '6deg', opacity: 1, offset: 0.6 }, { translate: '0 0', rotate: '0deg' }], {
          duration: 1000,
          easing: 'cubic-bezier(.3,.7,.4,1)',
        });
        return;
      case 'clock':
        A(
          [
            { rotate: '0deg' },
            { rotate: '-9deg', offset: 0.12 },
            { rotate: '-9deg', offset: 0.25 },
            { rotate: '9deg', offset: 0.37 },
            { rotate: '9deg', offset: 0.5 },
            { rotate: '-9deg', offset: 0.62 },
            { rotate: '-9deg', offset: 0.75 },
            { rotate: '0deg', offset: 0.87 },
            { rotate: '0deg' },
          ],
          { duration: 1600, easing: 'linear' },
        );
        return;
      // ---- body and feeling ----
      case 'cry':
        el.classList.add('fx-cry');
        at(() => {
          const p = particle(el, 'fx-tear');
          p.style.left = rnd(25, 75) + '%';
          p.style.top = '55%';
          fly(p, [{ translate: '0 0', scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, offset: 0.2 }, { translate: '0 1em', opacity: 0 }], { duration: 1400, easing: 'cubic-bezier(.6,0,1,1)' });
        });
        return;
      case 'kiss':
        el.classList.add('fx-kiss');
        at(() => {
          const p = particle(el, 'fx-heart', '♥');
          p.style.left = rnd(55, 90) + '%';
          p.style.top = '-20%';
          fly(p, [{ translate: '0 0', scale: 0.3, opacity: 0 }, { scale: 1, opacity: 1, offset: 0.3 }, { translate: '.2em -1em', scale: 0.8, opacity: 0 }], { duration: 1500 });
        });
        return;
      case 'eye':
        A([{ scale: '1 1' }, { scale: '1 .08', offset: 0.15 }, { scale: '1 1', offset: 0.3 }, { scale: '1 1', offset: 0.55 }, { scale: '1 .08', offset: 0.68 }, { scale: '1 1', offset: 0.8 }, { scale: '1 1' }], {
          duration: 1100,
          easing: 'ease-in-out',
        });
        return;
      case 'breathe':
        A([{ scale: 1 }, { scale: 1.14, offset: 0.25 }, { scale: 1, offset: 0.5 }, { scale: 1.1, offset: 0.75 }, { scale: 1 }], { duration: 3200, easing: 'ease-in-out' });
        return;
      case 'dream':
        el.classList.add('fx-dream');
        A([{ translate: '0 .1em', filter: 'blur(.08em)', opacity: 0.3 }, { translate: '0 -.06em', filter: 'blur(.02em)', opacity: 1, offset: 0.6 }, { translate: '0 0', filter: 'blur(0)' }], {
          duration: 1600,
          easing: 'ease-in-out',
        });
        return;
      case 'scream':
        A(
          [
            { scale: 1, translate: '0 0' },
            { scale: 1.45, translate: '-.03em .02em', offset: 0.2 },
            { scale: 1.4, translate: '.03em -.02em', offset: 0.35 },
            { scale: 1.42, translate: '-.03em 0', offset: 0.5 },
            { scale: 1.38, translate: '.02em .02em', offset: 0.65 },
            { scale: 1, translate: '0 0' },
          ],
          { duration: 900 },
        );
        return;
      case 'music':
        at(() => {
          for (let i = 0; i < 4; i++) {
            const p = particle(el, 'fx-note', i % 2 ? '♫' : '♪');
            p.style.left = rnd(10, 90) + '%';
            p.style.top = '-10%';
            fly(p, [{ translate: '0 0', opacity: 0, rotate: '0deg' }, { opacity: 1, offset: 0.25 }, { translate: rnd(-0.4, 0.4).toFixed(2) + 'em -1.1em', opacity: 0, rotate: rnd(-25, 25).toFixed(0) + 'deg' }], {
              duration: 1500,
              delay: i * 220,
            });
          }
        });
        return;
      // ---- whole line ----
      case 'bw':
        at(() => ctx.line && ctx.line.g && ctx.line.g.classList.add('fx-bw'));
        return;
      case 'slow':
        at(() => {
          if (!ctx.line || !ctx.line.g) return;
          for (const a of ctx.line.g.getAnimations({ subtree: true })) a.playbackRate = 0.4;
        });
        return;
      case 'turnaround':
        at(() => {
          if (!ctx.line || !ctx.line.P) return;
          for (const q of ctx.line.P)
            q.exit.animate([{ transform: 'perspective(1600px) rotateY(0deg)' }, { transform: 'perspective(1600px) rotateY(360deg)' }], {
              duration: 1100,
              easing: 'cubic-bezier(.5,0,.3,1)',
            });
        });
        return;
    }
    // held note: the word swells for as long as it's sung
    if (ctx.hold > 0.75) {
      A([{ scale: 1 }, { scale: 1 + Math.min(0.16, ctx.hold * 0.05) * R + 0.03 }], { duration: ctx.hold * 1000, easing: 'cubic-bezier(.3,0,.3,1)', fill: 'forwards' });
      return;
    }
    // belted words land bigger
    const v = ctx.mid || 0;
    if (v > 0.72) A([{ scale: 1 + (0.22 * R * (v - 0.6)) / 0.4 }, { scale: 1 }], { duration: 320 });
  }

  // Sparkles twinkling around the word
  function sparkles(el, n) {
    for (let i = 0; i < n; i++) {
      const p = particle(el, 'fx-spark', '✦');
      p.style.left = rnd(-5, 100) + '%';
      p.style.top = rnd(-40, 90) + '%';
      fly(p, [{ scale: 0, opacity: 0, rotate: '0deg' }, { scale: 1, opacity: 1, rotate: '90deg', offset: 0.4 }, { scale: 0, opacity: 0, rotate: '180deg' }], {
        duration: 900,
        delay: i * 140,
      });
    }
  }
  // It flickers on like a tube (A: the word's animate)
  function flickerOn(A) {
    A(
      [
        { opacity: 0.1, offset: 0 },
        { opacity: 1, offset: 0.1 },
        { opacity: 0.2, offset: 0.2 },
        { opacity: 1, offset: 0.35 },
        { opacity: 0.4, offset: 0.45 },
        { opacity: 1, offset: 0.55 },
        { opacity: 1, offset: 1 },
      ].map((k) => Object.assign(k, { easing: 'steps(1, end)' })),
      { duration: 900, easing: 'linear' },
    );
  }
  // A bolt drawn across the word, a jolt, the light flashing and the screen
  // too (softly, see screen)
  function bolt(el, ctx, A) {
    A([{ translate: '0 0' }, { translate: '.06em -.02em' }, { translate: '-.06em .02em' }, { translate: '0 0' }], {
      duration: 260,
      easing: 'linear',
    });
    later(el, ctx.delay, () => {
      const svg = strokes(el, 'fx-bolt', [[0.58, -0.1, 0.4, 0.45, 0.6, 0.45, 0.42, 1.05]], '#e6f2ff', 120, 0, 0.05);
      fly(svg, [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 700 });
      if (ctx.flashes) ctx.flash(...center(el, ctx));
    });
    screen('bolt', ctx);
  }

  // Each letter its own animation: fn(letter, index) → [keyframes, options]
  function perLetter(el, ctx, fn) {
    const ls = letters(el);
    if (!ls) return;
    ls.forEach((l, i) => {
      const [kf, o] = fn(l, i);
      l.animate(kf, Object.assign({ fill: 'backwards' }, o, { fill: o.fill === 'forwards' ? 'both' : o.fill || 'backwards' }));
    });
  }

  function color(el, ctx, c) {
    if (c === 'black') el.classList.add('fx-dark');
    else {
      el.style.setProperty('--fx-color', c);
      el.classList.add('fx-color');
    }
    anim(el, ctx, [{ filter: 'brightness(1.6)' }, { filter: 'brightness(1)' }], { duration: 600 });
  }

  // half: the bottom half breaks off and drops away; the word stays cut
  // through its middle (along its own line, however it is turned)
  function halfFx(el) {
    const mk = copies(el);
    mk('fx-top');
    mk('fx-low').animate([{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: '.05em .75em', rotate: '7deg', opacity: 0 }], {
      duration: 950,
      easing: 'cubic-bezier(.5,0,.8,.5)',
      fill: 'forwards',
    });
  }

  // door: the word opens at its middle like a double door (the top half up,
  // the bottom half down), light pours out of the gap, and it closes again
  function doorFx(el) {
    const mk = copies(el),
      slit = document.createElement('span');
    slit.className = 'fx-slit';
    el.appendChild(slit);
    const top = mk('fx-top'),
      low = mk('fx-low'),
      T = 1300,
      a = 0.3,
      b = 0.68,
      ease = 'cubic-bezier(.3,0,.2,1)';
    const door = (y) => [
      { translate: '0 0', scale: '1 1' },
      { translate: '0 ' + y, scale: '1 .86', offset: a, easing: 'linear' },
      { translate: '0 ' + y, scale: '1 .86', offset: b },
      { translate: '0 0', scale: '1 1' },
    ];
    top.animate(door('-.34em'), { duration: T, easing: ease });
    low.animate(door('.34em'), { duration: T, easing: ease });
    slit.animate(
      [
        { opacity: 0, scale: '.6 0' },
        { opacity: 1, scale: '1 1', offset: a },
        { opacity: 1, scale: '1 1', offset: b },
        { opacity: 0, scale: '.6 0' },
      ],
      { duration: T, easing: ease },
    );
    done(el, [top, low, slit], T + 20);
  }

  // switch: the two halves of the word start swapped and slide past each
  // other into place (one over, one under), trading colors as they cross
  function switchFx(el) {
    const chars = Array.from(el.textContent);
    if (chars.length < 2 || el.closest('[dir=rtl]')) return;
    const cut = Math.ceil(chars.length / 2),
      mk = copies(el),
      ca = mk('fx-part', chars.slice(0, cut).join('')),
      cb = mk('fx-part fx-end', chars.slice(cut).join(''));
    const wa = ca.offsetWidth,
      wb = cb.offsetWidth,
      text = ca.style.color,
      acc = getComputedStyle(el).getPropertyValue('--accent').trim() || text,
      T = 700,
      ease = 'cubic-bezier(.5,0,.3,1)';
    ca.animate(
      [
        { translate: wb + 'px 0', color: acc },
        { translate: wb / 2 + 'px -.5em', color: acc, offset: 0.45 },
        { translate: wb / 2 + 'px -.5em', color: text, offset: 0.55 },
        { translate: '0 0', color: text },
      ],
      { duration: T, easing: ease },
    );
    cb.animate(
      [
        { translate: -wa + 'px 0', color: text },
        { translate: -wa / 2 + 'px .5em', color: text, offset: 0.45 },
        { translate: -wa / 2 + 'px .5em', color: acc, offset: 0.55 },
        { translate: '0 0', color: text },
      ],
      { duration: T, easing: ease },
    );
    done(el, [ca, cb], T + 20);
  }

  // break: the word cracks diagonally and its two pieces drift a little apart
  function breakFx(el) {
    const mk = copies(el),
      a = mk('fx-shard-a'),
      b = mk('fx-shard-b');
    a.animate([{ translate: '0 0', rotate: '0deg' }, { translate: '-.06em -.04em', rotate: '-3deg' }], { duration: 500, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'forwards' });
    b.animate([{ translate: '0 0', rotate: '0deg' }, { translate: '.07em .06em', rotate: '4deg' }], { duration: 500, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'forwards' });
  }

  // cut: a slash, and the halves slide apart along it
  function cutFx(el) {
    const svg = strokes(el, 'fx-slash', [[-0.05, 0.85, 1.05, 0.15]], '#ffffff', 160);
    setTimeout(() => {
      svg.remove();
      const mk = copies(el),
        a = mk('fx-cut-a'),
        b = mk('fx-cut-b');
      a.animate([{ translate: '0 0' }, { translate: '-.12em -.05em' }], { duration: 400, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'forwards' });
      b.animate([{ translate: '0 0' }, { translate: '.12em .05em' }], { duration: 400, easing: 'cubic-bezier(.2,.9,.3,1)', fill: 'forwards' });
    }, 200);
  }

  // glitch: red and cyan copies split off and jitter, then it settles
  function glitchFx(el) {
    const mk = copies(el),
      r = mk('fx-glitch-r'),
      c = mk('fx-glitch-c'),
      m = mk('fx-glitch-m');
    const jit = (sx) => [
      { translate: '0 0' },
      { translate: sx * 0.08 + 'em -.02em' },
      { translate: -sx * 0.05 + 'em .03em' },
      { translate: sx * 0.1 + 'em 0' },
      { translate: '0 0' },
    ];
    r.animate(jit(1), { duration: 500, easing: 'steps(5)' });
    c.animate(jit(-1), { duration: 500, easing: 'steps(5)' });
    m.animate([{ clipPath: 'inset(30% 0 40% 0)', translate: '.1em 0' }, { clipPath: 'inset(60% 0 10% 0)', translate: '-.08em 0' }, { clipPath: 'inset(0 0 0 0)', translate: '0 0' }], {
      duration: 500,
      easing: 'steps(3)',
    });
    done(el, [r, c, m], 520);
  }

  // echo: copies of the word fade away behind it (into the distance for
  // the infinite ones)
  function echoFx(el, n, deep) {
    const mk = copies(el),
      parts = [];
    el.classList.remove('fx-hide');
    for (let i = 1; i <= n; i++) {
      const c = mk('fx-echo');
      parts.push(c);
      const s = deep ? 1 - i * 0.16 : 1 + i * 0.12;
      c.animate([{ scale: 1, opacity: 0.5, translate: '0 0' }, { scale: s, opacity: 0, translate: deep ? '0 ' + -i * 0.12 + 'em' : (i * 0.1).toFixed(2) + 'em 0' }], {
        duration: 900 + i * 180,
        delay: i * 90,
        easing: 'ease-out',
        fill: 'both',
      });
    }
    done(el, parts, 900 + n * 280);
  }

  // again: it stutters, showing two more times quickly
  function stutterFx(el) {
    const mk = copies(el),
      parts = [mk('fx-echo'), mk('fx-echo')];
    el.classList.remove('fx-hide');
    parts.forEach((c, i) => {
      c.animate([{ opacity: 0.7, translate: (i ? -0.12 : 0.12) + 'em 0' }, { opacity: 0, translate: '0 0' }], { duration: 220, delay: i * 120, iterations: 2, fill: 'both' });
    });
    el.animate([{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], { duration: 160, iterations: 3 });
    done(el, parts, 800);
  }

  // When the word it turns into is sung: the turning word fades out and the
  // new one comes out of a blur in its place, in the accent color
  function morph(s, ctx) {
    const el = s.el;
    s.morph.done = true;
    if (!el.isConnected) return;
    const o = document.createElement('span');
    o.className = 'fx-morph';
    o.textContent = s.morph.text;
    el.classList.add('fx-host', 'fx-fading');
    el.appendChild(o);
    // it turns into a material: the new word is made of it
    const k = kindOf(s.morph.text);
    if (IS_TEX.has(k)) texture(o, k);
    o.animate([{ opacity: 0, filter: 'blur(.2em)', scale: 1.4 }, { opacity: 1, filter: 'blur(0)', scale: 1 }], {
      duration: 560,
      easing: 'cubic-bezier(.2,.8,.3,1)',
      fill: 'backwards',
    });
    if (ctx.flashes) ctx.flash(...center(el, ctx));
  }

  // The whole-screen effects were cleared (a new song, the style turned off)
  function reset() {
    for (const k of Object.keys(SCREEN_ON)) delete SCREEN_ON[k];
  }

  Lyric.kinwords = { kindOf, phrases, morphPlan, play, morph, screen, reset, prepare, paint, ready, TEXTURES };
})(window.Lyric);
