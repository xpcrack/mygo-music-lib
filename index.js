// SongVault — MyGo Music 插件 v0.9.5
// 统一收藏清单（插件自持）+ 点赞自动下载 + 可选远程保险库（音乐留 PC）。
// 数据源：flac.music.hi.cn 的 myhkw 平台（wy / kw 两路）+ YouTube（yt-dlp，补下架/无版权的歌）。
// 注意：上游已弃用平台的旧直连（wyy 已挂）；搜索 / 取流都要带 UA + Referer。

const API_BASE = "https://flac.music.hi.cn/ajax.php?act=";
const SITE = "https://flac.music.hi.cn/";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const PAGE = 20;
const REQ_TIMEOUT = 9000;

function t(s) {
  try {
    return host.t(s);
  } catch (e) {
    return s;
  }
}

function fail(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// 轻量调试环：出错原因写进插件 storage 的 dbg 键（最多 30 条）。
function dbg(msg) {
  try {
    const a = host.storage.get("dbg");
    const arr = Array.isArray(a) ? a : [];
    arr.push(new Date().toISOString().slice(11, 19) + " " + String(msg).slice(0, 260));
    while (arr.length > 30) arr.shift();
    host.storage.set("dbg", arr);
  } catch (e) {}
  try {
    console.log("[SongVault]", msg);
  } catch (e) {}
}

// ===================== 歌曲去重（跨平台同一首歌 = 一条） =====================
// 繁→简（OpenCC TSCharacters）：网易云多是简体、YouTube Music 多是繁体，归一化后才能对上
const T2S_PAIRS = "㑯㑔㑳㑇㑶㐹㓨刾㗲𠵾㘚㘎㜄㚯㜏㛣㜢𡞱㠏㟆㠣𫵷㥮㤘㩜㨫㩳㧐㩵擜㺏𤠋䁪𥇢䁻䀥䃮鿎䊷䌶䋙䌺䋚䌻䋹䌿䋻䌾䍦䍠䎱䎬䓣𬜯䙡䙌䜀䜧䝼䞍䡵𫟦䥇䦂䥑鿏䥕𬭯䥱䥾䦛䦶䦟䦷䧢𨸟䮄𫠊䯀䯅䰾鲃䱷䲣䱽䲝䲁鳚䲘鳤䴉鹮丟丢並并亂乱亙亘亞亚佇伫佈布佔占併并來来侖仑侶侣侷局俁俣係系俔伣俠侠俥伡俬私倀伥倆俩倈俫倉仓個个們们倖幸倫伦倲㑈偉伟偑㐽側侧偵侦偽伪傌㐷傑杰傖伧傘伞備备傢家傭佣傯偬傳传傴伛債债傷伤傾倾僂偻僅仅僉佥僑侨僕仆僞伪僤𫢸僥侥僨偾僱雇價价儀仪儁俊儂侬億亿儈侩儉俭儎傤儐傧儔俦儕侪償偿優优儲储儷俪儸㑩儺傩儻傥儼俨兇凶兌兑兒儿兗兖內内兩两冊册冑胄冪幂凈净凍冻凜凛凱凯別别刪删剄刭則则剎刹剗刬剛刚剝剥剮剐剴剀創创剷铲劇剧劉刘劊刽劌刿劍剑劏㓥劑剂劚㔉勁劲動动務务勛勋勝胜勞劳勢势勩勚勱劢勳勋勵励勸劝勻匀匭匦匯汇匱匮區区協协卹恤卻却卽即厙厍厠厕厤历厭厌厲厉厴厣參参叄叁叢丛吳吴吶呐呂吕咼呙員员唄呗唸念問问啓启啞哑啟启啢唡喎㖞喚唤喪丧喫吃喬乔單单喲哟嗆呛嗇啬嗊唝嗎吗嗚呜嗩唢嗰𠮶嗶哔嘆叹嘍喽嘓啯嘔呕嘖啧嘗尝嘜唛嘩哗嘮唠嘯啸嘰叽嘵哓嘸呒嘽啴噓嘘噚㖊噝咝噠哒噥哝噦哕噯嗳噲哙噴喷噸吨嚀咛嚇吓嚌哜嚐尝嚕噜嚙啮嚥咽嚦呖嚧𠰷嚨咙嚮向嚲亸嚳喾嚴严嚶嘤囀啭囁嗫囂嚣囅冁囈呓囉啰囌苏囑嘱囪囱圇囵國国圍围園园圓圆圖图團团垻坝埡垭埨𫭢埰采執执堅坚堊垩堖垴堝埚堯尧報报場场塊块塋茔塏垲塒埘塗涂塚冢塢坞塤埙塵尘塸𫭟塹堑塿𪣻墊垫墜坠墠𫮃墮堕墰坛墳坟墶垯墻墙墾垦壇坛壋垱壎埙壓压壗𡋤壘垒壙圹壚垆壜坛壞坏壟垄壠垅壢坜壩坝壪塆壯壮壺壶壼壸壽寿夠够夢梦夾夹奐奂奧奥奩奁奪夺奬奖奮奋奼姹妝妆姍姗姦奸娙𫰛娛娱婁娄婦妇婭娅媧娲媯妫媰㛀媼媪媽妈嫋袅嫗妪嫵妩嫺娴嫻娴嫿婳嬀妫嬃媭嬈娆嬋婵嬌娇嬙嫱嬡嫒嬤嬷嬪嫔嬰婴嬸婶孃娘孋㛤孌娈孫孙學学孻𡥧孿孪宮宫寀采寢寝實实寧宁審审寫写寬宽寵宠寶宝將将專专尋寻對对導导尷尴屆届屍尸屓屃屜屉屢屡層层屨屦屬属岡冈峯峰峴岘島岛峽峡崍崃崑昆崗岗崢峥崬岽嵐岚嵗岁嵽𫶇嵾㟥嶁嵝嶄崭嶇岖嶔嵚嶗崂嶠峤嶢峣嶧峄嶨峃嶮崄嶸嵘嶺岭嶼屿嶽岳巋岿巒峦巔巅巖岩巘𪩘巰巯巹卺帥帅師师帳帐帶带幀帧幃帏幓㡎幗帼幘帻幟帜幣币幫帮幬帱幷并幹干幾几庫库廁厕廂厢廄厩廈厦廎庼廕荫廚厨廝厮廞𫷷廟庙廠厂廡庑廢废廣广廩廪廳厅弒弑弔吊弳弪張张強强彄𫸩彆别彈弹彌弥彎弯彔录彙汇彠彟彥彦彫雕彲彨彿佛後后徑径從从徠徕復复徹彻恆恒恥耻悅悦悞悮悵怅悶闷悽凄惡恶惱恼惲恽惻恻愛爱愜惬愨悫愴怆愷恺愾忾慄栗態态慍愠慘惨慚惭慟恸慣惯慤悫慪怄慫怂慮虑慳悭慶庆慺㥪慼戚慾欲憂忧憊惫憐怜憑凭憒愦憖慭憚惮憤愤憫悯憮怃憲宪憶忆懇恳應应懌怿懍懔懞蒙懟怼懣懑懤㤽懨恹懲惩懶懒懷怀懸悬懺忏懼惧懾慑戀恋戇戆戔戋戧戗戩戬戱戯戲戏戶户拋抛拚拼挩捝挱挲挾挟捨舍捫扪捱挨捲卷掃扫掄抡掆㧏掗挜掙挣掛挂採采揀拣揚扬換换揮挥揯搄損损搖摇搗捣搧扇搵揾搶抢摑掴摜掼摟搂摯挚摳抠摶抟摺折摻掺撈捞撏挦撐撑撓挠撝㧑撟挢撣掸撥拨撫抚撲扑撳揿撻挞撾挝撿捡擁拥擄掳擇择擊击擋挡擓㧟擔担據据擠挤擡抬擬拟擯摈擰拧擱搁擲掷擴扩擷撷擺摆擻擞擼撸擽㧰擾扰攄摅攆撵攏拢攔拦攖撄攙搀攛撺攜携攝摄攢攒攣挛攤摊攪搅攬揽敎教敓敚敗败敘叙敵敌數数斂敛斃毙斆敩斕斓斬斩斷断旂旗旣既時时晉晋晛𬀪晝昼暈晕暉晖暐𬀩暘旸暢畅暫暂曄晔曆历曇昙曉晓曏向曖暧曠旷曥𣆐曨昽曬晒書书會会朥𦛨朧胧朮术東东枴拐柵栅柺拐査查桱𣐕桿杆梔栀梘枧梜𬂩條条梟枭梲棁棄弃棊棋棖枨棗枣棟栋棡㭎棧栈棲栖棶梾椲㭏楊杨楓枫楨桢業业極极榘矩榦干榪杩榮荣榲榅榿桤構构槍枪槓杠槤梿槧椠槨椁槮椮槳桨槶椢槼椝樁桩樂乐樅枞樑梁樓楼標标樞枢樢㭤樣样樧榝樫㭴樳桪樸朴樹树樺桦樿椫橈桡橋桥機机橢椭橫横橯𣓿檁檩檉柽檔档檜桧檟槚檢检檣樯檮梼檯台檳槟檸柠檻槛櫃柜櫍𬃊櫓橹櫚榈櫛栉櫝椟櫞橼櫟栎櫥橱櫧槠櫨栌櫪枥櫫橥櫬榇櫱蘖櫳栊櫸榉櫻樱欄栏欅榉權权欏椤欒栾欓𣗋欖榄欞棂欽钦歎叹歐欧歟欤歡欢歲岁歷历歸归歿殁殘残殞殒殤殇殨㱮殫殚殭僵殮殓殯殡殰㱩殲歼殺杀殻壳殼壳毀毁毆殴毿毵氂牦氈毡氌氇氣气氫氢氬氩氳氲汎泛汙污決决沒没沖冲況况泝溯洩泄洶汹浹浃浿𬇙涇泾涗涚涼凉淒凄淚泪淥渌淨净淩凌淪沦淵渊淶涞淺浅渙涣減减渢沨渦涡測测渾浑湊凑湋𣲗湞浈湧涌湯汤溈沩準准溝沟溫温溮浉溳涢溼湿滄沧滅灭滌涤滎荥滙汇滬沪滯滞滲渗滷卤滸浒滻浐滾滚滿满漁渔漊溇漍𬇹漚沤漢汉漣涟漬渍漲涨漵溆漸渐漿浆潁颍潑泼潔洁潕𣲘潙沩潚㴋潛潜潤润潯浔潰溃潷滗潿涠澀涩澆浇澇涝澐沄澗涧澠渑澤泽澦滪澩泶澫𬇕澮浍澱淀澾㳠濁浊濃浓濄㳡濆𣸣濕湿濘泞濚溁濛蒙濜浕濟济濤涛濧㳔濫滥濰潍濱滨濺溅濼泺濾滤瀂澛瀅滢瀆渎瀇㲿瀉泻瀏浏瀕濒瀘泸瀝沥瀟潇瀠潆瀦潴瀧泷瀨濑瀲潋瀾澜灃沣灄滠灑洒灒𪷽灕漓灘滩灙𣺼灝灏灡㳕灣湾灤滦灧滟灩滟災灾為为烏乌烴烃無无煉炼煒炜煙烟煢茕煥焕煩烦煬炀煱㶽熅煴熒荧熗炝熰𬉼熱热熲颎熾炽燀𬊤燁烨燈灯燉炖燒烧燖𬊈燙烫燜焖營营燦灿燬毁燭烛燴烩燶㶶燻熏燼烬燾焘爍烁爐炉爛烂爭争爲为爺爷爾尔牀床牆墙牘牍牴抵牽牵犖荦犛牦犢犊犧牺狀状狹狭狽狈猙狰猶犹猻狲獁犸獃呆獄狱獅狮獎奖獨独獪狯獫猃獮狝獰狞獱㺍獲获獵猎獷犷獸兽獺獭獻献獼猕玀猡現现琱雕琺珐琿珲瑋玮瑒玚瑣琐瑤瑶瑩莹瑪玛瑲玱璉琏璊𫞩璕𬍤璗𬍡璡琎璣玑璦瑷璫珰璯㻅環环璵玙璸瑸璽玺璿璇瓅𬍛瓊琼瓏珑瓔璎瓚瓒瓛𤩽甌瓯甕瓮產产産产畝亩畢毕異异畵画當当疇畴疊叠痙痉痠酸痾疴瘂痖瘋疯瘍疡瘓痪瘞瘗瘡疮瘧疟瘮瘆瘲疭瘺瘘瘻瘘療疗癆痨癇痫癉瘅癒愈癘疠癟瘪癡痴癢痒癤疖癥症癧疬癩癞癬癣癭瘿癮瘾癰痈癱瘫癲癫發发皁皂皚皑皰疱皸皲皺皱盃杯盜盗盞盏盡尽監监盤盘盧卢盪荡眞真眥眦眾众睍𪾢睏困睜睁睞睐瞘眍瞜䁖瞞瞒瞶瞆瞼睑矇蒙矓眬矚瞩矯矫硃朱硜硁硤硖硨砗硯砚碕埼碩硕碭砀碸砜確确碼码碽䂵磑硙磚砖磠硵磣碜磧碛磯矶磽硗磾䃅礄硚礎础礐𬒈礙碍礦矿礪砺礫砾礬矾礱砻祿禄禍祸禎祯禕祎禡祃禦御禪禅禮礼禰祢禱祷禿秃秈籼稅税稈秆稏䅉稜棱稟禀種种稱称穀谷穇䅟穌稣積积穎颖穠秾穡穑穢秽穩稳穫获穭穞窩窝窪洼窮穷窯窑窵窎窶窭窺窥竄窜竅窍竇窦竈灶竊窃竪竖競竞筆笔筍笋筧笕筴䇲箇个箋笺箏筝節节範范築筑篋箧篔筼篠筿篢𬕂篤笃篩筛篳筚篸𥮾簀箦簍篓簑蓑簞箪簡简簣篑簫箫簹筜簽签簾帘籃篮籅𥫣籌筹籔䉤籙箓籛篯籜箨籟籁籠笼籤签籩笾籪簖籬篱籮箩籲吁粵粤糉粽糝糁糞粪糧粮糰团糲粝糴籴糶粜糹纟糾纠紀纪紂纣紃𬘓約约紅红紆纡紇纥紈纨紉纫紋纹納纳紐纽紓纾純纯紕纰紖纼紗纱紘纮紙纸級级紛纷紜纭紝纴紞𬘘紡纺紬䌷紮扎細细紱绂紲绁紳绅紵纻紹绍紺绀紼绋紿绐絀绌終终絃弦組组絅䌹絆绊絎绗結结絕绝絛绦絝绔絞绞絡络絢绚給给絨绒絪𬘡絰绖統统絲丝絳绛絶绝絹绢絺𫄨綁绑綃绡綄𬘫綆绠綈绨綉绣綌绤綎𬘩綏绥綐䌼綑捆經经綖𫄧綜综綝𬘭綞缍綠绿綡𫟅綢绸綣绻綧𬘯綪𬘬綫线綬绶維维綯绹綰绾綱纲網网綳绷綴缀綸纶綹绺綺绮綻绽綽绰綾绫綿绵緄绲緇缁緊紧緋绯緑绿緒绪緓绬緔绱緗缃緘缄緙缂緝缉緞缎締缔緡缗緣缘緦缌編编緩缓緬缅緯纬緱缑緲缈練练緶缏緹缇緻致緼缊縈萦縉缙縊缢縋缒縐绉縑缣縕缊縗缞縛缚縝缜縞缟縟缛縣县縧绦縫缝縭缡縮缩縯𬙂縱纵縲缧縳䌸縴纤縵缦縶絷縷缕縹缥總总績绩繃绷繅缫繆缪繒缯織织繕缮繚缭繞绕繡绣繢缋繩绳繪绘繫系繭茧繮缰繯缳繰缲繳缴繶𫄷繸䍁繹绎繻𦈡繼继繽缤繾缱繿䍀纁𫄸纆𬙊纇颣纈缬纊纩續续纍累纏缠纓缨纔才纕𬙋纖纤纘缵纜缆缽钵罃䓨罈坛罌罂罎坛罰罚罵骂罷罢羅罗羆罴羈羁羋芈羣群羥羟羨羡義义羶膻習习翫玩翬翚翹翘翽翙耬耧耮耢聖圣聞闻聯联聰聪聲声聳耸聵聩聶聂職职聹聍聽听聾聋肅肃脅胁脈脉脛胫脣唇脫脱脹胀腎肾腖胨腡脶腦脑腫肿腳脚腸肠膃腽膕腘膚肤膞䏝膠胶膢𦝼膩腻膽胆膾脍膿脓臉脸臍脐臏膑臘腊臚胪臟脏臠脔臢臜臥卧臨临臺台與与興兴舉举舊旧舖铺舘馆艙舱艤舣艦舰艫舻艱艰艷艳芻刍苧苎茲兹荊荆莊庄莖茎莢荚莧苋華华菴庵菸烟萇苌萊莱萬万萴荝萵莴葉叶葒荭葤荮葦苇葯药葷荤蒍𫇭蒓莼蒔莳蒕蒀蒞莅蒼苍蓀荪蓆席蓋盖蓮莲蓯苁蓴莼蓽荜蔄𬜬蔔卜蔘参蔞蒌蔣蒋蔥葱蔦茑蔭荫蔯𫈟蔿𫇭蕁荨蕆蒇蕎荞蕒荬蕓芸蕕莸蕘荛蕢蒉蕩荡蕪芜蕭萧蕷蓣薀蕰薈荟薊蓟薌芗薑姜薔蔷薘荙薟莶薦荐薩萨薴苧薵䓓薺荠藍蓝藎荩藝艺藥药藪薮藭䓖藴蕴藶苈藹蔼藺蔺蘀萚蘄蕲蘆芦蘇苏蘊蕴蘚藓蘞蔹蘟𦻕蘢茏蘭兰蘺蓠蘿萝虆蔂虉𬟁處处虛虚虜虏號号虧亏虯虬蛺蛱蛻蜕蜆蚬蝀𬟽蝕蚀蝟猬蝦虾蝨虱蝸蜗螄蛳螞蚂螢萤螮䗖螻蝼螿螀蟄蛰蟈蝈蟎螨蟣虮蟬蝉蟯蛲蟲虫蟳𫊻蟶蛏蟻蚁蠁蚃蠅蝇蠆虿蠍蝎蠐蛴蠑蝾蠔蚝蠟蜡蠣蛎蠨蟏蠱蛊蠶蚕蠻蛮衆众衊蔑術术衕同衚胡衛卫衝冲袞衮裊袅裏里補补裝装裡里製制複复褌裈褘袆褲裤褳裢褸褛褻亵襀𫌀襇裥襉裥襏袯襖袄襝裣襠裆襤褴襪袜襯衬襲袭襴襕覈核見见覎觃規规覓觅視视覘觇覡觋覥觍覦觎親亲覬觊覯觏覲觐覷觑覺觉覽览覿觌觀观觴觞觶觯觸触訁讠訂订訃讣計计訊讯訌讧討讨訏𬣙訐讦訒讱訓训訕讪訖讫記记訛讹訝讶訟讼訣诀訥讷訩讻訪访設设許许訴诉訶诃診诊註注証证詀𧮪詁诂詆诋詎讵詐诈詒诒詔诏評评詖诐詗诇詘诎詛诅詝𬣞詞词詠咏詡诩詢询詣诣試试詩诗詪𬣳詫诧詬诟詭诡詮诠詰诘話话該该詳详詵诜詷𫍣詼诙詿诖誄诔誅诛誆诓誇夸誌志認认誑诳誒诶誕诞誘诱誚诮語语誠诚誡诫誣诬誤误誥诰誦诵誨诲說说説说誰谁課课誶谇誹诽誼谊誾訚調调諂谄諄谆談谈諉诿請请諍诤諏诹諑诼諒谅諓𬣡論论諗谂諛谀諜谍諝谞諞谝諟𬤊諡谥諢诨諤谔諦谛諧谐諭谕諱讳諲𬤇諳谙諴𫍯諶谌諷讽諸诸諺谚諼谖諾诺謀谋謁谒謂谓謄誊謅诌謊谎謎谜謏𫍲謐谧謔谑謖谡謗谤謙谦謚谥講讲謝谢謠谣謡谣謨谟謫谪謬谬謭谫謳讴謹谨謾谩譁哗證证譎谲譏讥譓𬤝譖谮識识譙谯譚谭譜谱譞𫍽譟噪譫谵譭毁譯译議议譴谴護护譸诪譽誉讀读讅谉變变讋詟讌䜩讒谗讓让讕谰讖谶讚赞讜谠讞谳豈岂豎竖豐丰豔艳豬猪豶豮貍狸貓猫貙䝙貝贝貞贞貟贠負负財财貢贡貧贫貨货販贩貪贪貫贯責责貯贮貰贳貳贰貴贵貶贬貸贷貺贶費费貼贴貽贻貿贸賀贺賁贲賂赂賃赁賄贿賅赅資资賈贾賊贼賑赈賒赊賓宾賕赇賙赒賚赉賜赐賞赏賠赔賡赓賢贤賣卖賤贱賦赋賧赕質质賫赍賬账賭赌賰䞐賴赖賵赗賺赚賻赙購购賽赛賾赜贄贽贅赘贇赟贈赠贊赞贋赝贍赡贏赢贐赆贓赃贔赑贖赎贗赝贛赣贜赃赬赪趕赶趙赵趨趋趲趱跡迹踐践踰逾踴踊蹌跄蹕跸蹟迹蹠跖蹣蹒蹤踪蹺跷躂跶躉趸躊踌躋跻躍跃躎䟢躑踯躒跞躓踬躕蹰躚跹躡蹑躥蹿躦躜躪躏軀躯車车軋轧軌轨軍军軏𫐄軑轪軒轩軔轫軛轭軝𬨂軟软軤轷軫轸軲轱軸轴軹轵軺轺軻轲軼轶軾轼較较輄𨐈輅辂輇辁輈辀載载輊轾輋𪨶輒辄輓挽輔辅輕轻輗𫐐輛辆輜辎輝辉輞辋輟辍輥辊輦辇輩辈輪轮輬辌輮𫐓輯辑輳辏輶𬨎輸输輻辐輼辒輾辗輿舆轀辒轂毂轄辖轅辕轆辘轉转轍辙轎轿轔辚轟轰轡辔轢轹轤轳辦办辭辞辮辫辯辩農农迴回這这連连週周進进遊游運运過过達达違违遙遥遜逊遞递遠远遡溯適适遲迟遶绕遷迁選选遺遗遼辽邁迈還还邇迩邊边邏逻邐逦郟郏郵邮鄆郓鄉乡鄒邹鄔邬鄖郧鄧邓鄩𬩽鄭郑鄰邻鄲郸鄳𫑡鄴邺鄶郐鄺邝酇酂酈郦醃腌醖酝醜丑醞酝醟蒏醣糖醫医醬酱醱酦醲𬪩釀酿釁衅釃酾釅酽釋释釒钅釓钆釔钇釕钌釗钊釘钉釙钋針针釣钓釤钐釦扣釧钏釩钒釴𬬩釵钗釷钍釹钕釺钎釾䥺釿𬬱鈀钯鈁钫鈃钘鈄钭鈅钥鈇𫓧鈈钚鈉钠鈍钝鈎钩鈐钤鈑钣鈒钑鈔钞鈕钮鈞钧鈡钟鈣钙鈥钬鈦钛鈧钪鈮铌鈰铈鈳钶鈴铃鈷钴鈸钹鈹铍鈺钰鈽钸鈾铀鈿钿鉀钾鉆钻鉈铊鉉铉鉊𬬿鉋铇鉍铋鉑铂鉕钷鉗钳鉚铆鉛铅鉝𫟷鉞钺鉢钵鉤钩鉥𬬸鉦钲鉧𬭁鉬钼鉭钽鉮𬬹鉳锫鉶铏鉷𫟹鉸铰鉺铒鉻铬鉿铪銀银銃铳銅铜銈𫓯銍铚銑铣銓铨銖铢銘铭銚铫銛铦銜衔銠铑銣铷銥铱銦铟銨铵銩铥銪铕銫铯銬铐銱铞銳锐銶𨱇銷销銹锈銻锑銼锉鋁铝鋃锒鋅锌鋇钡鋌铤鋏铗鋐𬭎鋒锋鋗𫓶鋙铻鋝锊鋟锓鋣铘鋤锄鋥锃鋦锔鋨锇鋩铓鋪铺鋭锐鋮铖鋯锆鋰锂鋱铽鋶锍鋸锯鋹𬬮鋼钢錀𬬭錁锞錄录錆锖錇锫錈锩錏铔錐锥錒锕錕锟錘锤錙锱錚铮錛锛錞𬭚錟锬錠锭錡锜錢钱錤𫓹錦锦錨锚錩锠錫锡錮锢錯错録录錳锰錶表錸铼錼镎鍀锝鍁锨鍃锪鍅钫鍆钔鍇锴鍈锳鍋锅鍍镀鍔锷鍘铡鍚钖鍛锻鍠锽鍤锸鍥锲鍩锘鍬锹鍭𬭤鍰锾鍵键鍶锶鍺锗鍼针鎂镁鎄锿鎇镅鎊镑鎌镰鎓𬭩鎔镕鎖锁鎘镉鎚锤鎛镈鎝𨱏鎡镃鎢钨鎣蓥鎦镏鎧铠鎩铩鎪锼鎬镐鎭镇鎮镇鎰镒鎲镋鎳镍鎵镓鎶鿔鎸镌鎿镎鏃镞鏈链鏌镆鏍镙鏏𬭬鏐镠鏑镝鏗铿鏘锵鏜镗鏝镘鏞镛鏟铲鏡镜鏢镖鏤镂鏨錾鏰镚鏵铧鏷镤鏹镪鏺䥽鏻𬭸鏽锈鐃铙鐄𨱑鐇𫔍鐋铴鐍𫔎鐏𨱔鐐镣鐒铹鐓镦鐔镡鐘钟鐙镫鐝镢鐠镨鐥䦅鐦锎鐧锏鐨镄鐩𬭼鐫镌鐮镰鐯䦃鐲镯鐳镭鐵铁鐶镮鐸铎鐺铛鐽𫟼鐿镱鑄铸鑊镬鑌镔鑑鉴鑒鉴鑔镲鑕锧鑞镴鑠铄鑣镳鑥镥鑭镧鑰钥鑱镵鑲镶鑷镊鑹镩鑼锣鑽钻鑾銮鑿凿钂镋長长門门閂闩閃闪閆闫閈闬閉闭閌闶閎闳閏闰閑闲間间閔闵閘闸閡阂閣阁閤合閥阀閨闺閩闽閫阃閬阆閭闾閱阅閲阅閶阊閹阉閻阎閼阏閽阍閾阈閿阌闃阒闆板闇暗闈闱闉𬮱闊阔闋阕闌阑闍阇闐阗闑𫔶闒阘闓闿闔阖闕阙闖闯關关闞阚闠阓闡阐闢辟闤阛闥闼陘陉陝陕陣阵陰阴陳陈陸陆陽阳隉陧隊队階阶隑𬮿隕陨際际隤𬯎隨随險险隮𬯀隯陦隱隐隴陇隸隶隻只雋隽雖虽雙双雛雏雜杂雞鸡離离難难雲云電电霑沾霢霡霧雾霽霁靂雳靄霭靆叇靈灵靉叆靚靓靜静靝靔靨靥鞏巩鞝绱鞦秋鞽鞒韁缰韃鞑韆千韉鞯韋韦韌韧韍韨韓韩韙韪韜韬韞韫韻韵響响頁页頂顶頃顷項项順顺頇顸須须頊顼頌颂頍𫠆頎颀頏颃預预頑顽頒颁頓顿頔𬱖頗颇領领頜颌頠𬱟頡颉頤颐頦颏頭头頮颒頰颊頲颋頴颕頵𫖳頷颔頸颈頹颓頻频頽颓顆颗題题額额顎颚顏颜顒颙顓颛顔颜顗𫖮顙颡顛颠類类顢颟顥颢顧顾顫颤顬颥顯显顰颦顱颅顳颞顴颧風风颭飐颮飑颯飒颱台颳刮颶飓颸飔颻飖颼飕飀飗飄飘飆飙飈飚飛飞飠饣飢饥飣饤飥饦飩饨飪饪飫饫飭饬飯饭飱飧飲饮飴饴飼饲飽饱飾饰飿饳餃饺餄饸餅饼餈糍餉饷養养餌饵餎饹餏饻餑饽餒馁餓饿餕馂餖饾餗𫗧餚肴餛馄餜馃餞饯餡馅館馆餳饧餶馉餷馇餸𩠌餺馎餼饩餾馏餿馊饁馌饃馍饅馒饈馐饉馑饊馓饋馈饌馔饑饥饒饶饗飨饘𫗴饜餍饞馋饢馕馬马馭驭馮冯馱驮馳驰馴驯馹驲馼𫘜駁驳駃𫘝駉𬳶駐驻駑驽駒驹駓𬳵駔驵駕驾駘骀駙驸駛驶駝驼駟驷駡骂駢骈駪𬳽駭骇駰骃駱骆駸骎駼𬳿駿骏騁骋騂骍騄𫘧騅骓騊𫘦騌骔騍骒騎骑騏骐騑𬴂騖骛騙骗騞𬴃騠𫘨騤骙騧䯄騫骞騭骘騮骝騰腾騱𫘬騵𫘪騶驺騷骚騸骟騾骡驀蓦驁骜驂骖驃骠驅驱驊骅驌骕驍骁驎𬴊驏骣驕骄驗验驚惊驛驿驟骤驢驴驤骧驥骥驦骦驪骊驫骉骯肮髏髅髒脏體体髕髌髖髋髮发鬆松鬍胡鬚须鬢鬓鬥斗鬧闹鬨哄鬩阋鬮阄鬱郁鬹鬶魎魉魘魇魚鱼魛鱽魟𫚉魢鱾魨鲀魯鲁魴鲂魷鱿魺鲄鮀𬶍鮁鲅鮃鲆鮆𫚖鮈𬶋鮊鲌鮋鲉鮍鲏鮎鲇鮐鲐鮑鲍鮒鲋鮓鲊鮚鲒鮜鲘鮝鲞鮞鲕鮟𩽾鮠𬶏鮡𬶐鮣䲟鮦鲖鮪鲔鮫鲛鮭鲑鮮鲜鮳鲓鮶鲪鮸𩾃鮺鲝鯀鲧鯁鲠鯇鲩鯉鲤鯊鲨鯒鲬鯔鲻鯕鲯鯖鲭鯗鲞鯛鲷鯝鲴鯡鲱鯢鲵鯤鲲鯧鲳鯨鲸鯪鲮鯫鲰鯰鲶鯴鲺鯷鳀鯻𬶟鯽鲫鯿鳊鰁鳈鰂鲗鰃鳂鰆䲠鰈鲽鰉鳇鰊𬶠鰌䲡鰍鳅鰏鲾鰐鳄鰒鳆鰓鳃鰛鳁鰜鳒鰟鳑鰠鳋鰣鲥鰤𫚕鰥鳏鰧䲢鰨鳎鰩鳐鰭鳍鰮鳁鰱鲢鰲鳌鰳鳓鰵鳘鰶𬶭鰷鲦鰹鲣鰺鲹鰻鳗鰼鳛鰾鳔鱀𬶨鱂鳉鱅鳙鱇𩾌鱈鳕鱉鳖鱒鳟鱔鳝鱖鳜鱗鳞鱘鲟鱚𬶮鱝鲼鱟鲎鱠鲙鱣鳣鱤鳡鱧鳢鱨鲿鱭鲚鱯鳠鱲𫚭鱷鳄鱸鲈鱺鲡鳥鸟鳧凫鳩鸠鳬凫鳲鸤鳳凤鳴鸣鳶鸢鳾䴓鴆鸩鴇鸨鴉鸦鴒鸰鴕鸵鴛鸳鴝鸲鴞鸮鴟鸱鴣鸪鴦鸯鴨鸭鴯鸸鴰鸹鴴鸻鴷䴕鴻鸿鴿鸽鵁䴔鵂鸺鵃鸼鵏𬷕鵐鹀鵑鹃鵒鹆鵓鹁鵜鹈鵝鹅鵟𫛭鵠鹄鵡鹉鵪鹌鵬鹏鵮鹐鵯鹎鵲鹊鵷鹓鵾鹍鶄䴖鶇鸫鶉鹑鶊鹒鶓鹋鶖鹙鶘鹕鶚鹗鶠𬸘鶡鹖鶥鹛鶩鹜鶪䴗鶬鸧鶯莺鶱𬸣鶲鹟鶴鹤鶹鹠鶺鹡鶻鹘鶼鹣鶿鹚鷀鹚鷁鹢鷂鹞鷄鸡鷉䴘鷊鹝鷓鹧鷖鹥鷗鸥鷙鸷鷚鹨鷟𬸦鷥鸶鷦鹪鷫鹔鷭𬸪鷯鹩鷲鹫鷳鹇鷴鹇鷸鹬鷹鹰鷺鹭鷽鸴鸂㶉鸇鹯鸊䴙鸌鹱鸏鹲鸑𬸚鸕鸬鸘鹴鸚鹦鸛鹳鸝鹂鸞鸾鹵卤鹹咸鹺鹾鹼碱鹽盐麗丽麥麦麩麸麫面麬𤿲麯曲麳𪎌黃黄黌黉點点黨党黲黪黴霉黶黡黷黩黽黾黿鼋鼂鼌鼉鼍鼕冬鼴鼹齊齐齋斋齎赍齏齑齒齿齔龀齕龁齗龂齘𬹼齙龅齜龇齟龃齠龆齡龄齣出齦龈齪龊齬龉齮𬺈齯𫠜齲龋齶腭齷龌齼𬺓龍龙龎厐龐庞龑䶮龔龚龕龛龜龟鿁䜤鿓鿒𠁞𠀾𠗣㓆𡃕𠴛𡅏𠲥𡑍𫭼𡑭𡋗𡓾𡋀𡔖𡍣𡞵㛟𡠹㛿𡢃㛠𡮉𡭜𡮣𡭬𡳳𡳃𡻕岁𡾱㟜𢣚𢘝𢶫𢫞𢹿𢬦𣈶暅𣙎㭣𣞻𣘓𣠩𣞎𣠲𣑶𣯶毶𣾷㳢𤁣𣺽𤅶𣷷𤓩𤊰𤪺㻘𤫩㻏𤳸𤳄𥊝𥅿𥌃𥅘𥕥𥐰𥖅𥐯𥗽𬒗𥢢䅪𥸠𥮋𥼽𥹥𦘧𡳒𦣎𦟗𦪙䑽𧜗䘞𧜵䙊𧝞䘛𧟀𧝧𧩙䜥𧵳䞌𧶧䞎𨊰䢀𨊸䢁𨋢䢂𨤻𨤰𨦫䦀𨧀𬭊𨧜䦁𨨏𬭛𨭆𬭶𨭎𬭳𨯅䥿𩞯䭪𩠴𩠠𩣑䯃𩶘䲞𰻞𰻝";
let T2S_MAP = null;

function toSimp(str) {
  if (!T2S_MAP) {
    T2S_MAP = new Map();
    const cs = Array.from(T2S_PAIRS); // 表里有非 BMP 字（代理对），不能按 charAt 切
    for (let i = 0; i + 1 < cs.length; i += 2) T2S_MAP.set(cs[i], cs[i + 1]);
  }
  let out = "";
  for (const ch of String(str == null ? "" : str)) {
    const m = T2S_MAP.get(ch);
    out += m == null ? ch : m;
  }
  return out;
}

// 归一化：繁转简、小写、去标点空白；**保留括号里的版本说明**
// （「胭脂泪(DJ版)」和「胭脂泪」是不同的歌，不能合并）
function normText(str) {
  let x = toSimp(String(str == null ? "" : str)).toLowerCase();
  x = x.replace(/[（]/g, "(").replace(/[）]/g, ")").replace(/[【\[]/g, "[").replace(/[】\]]/g, "]");
  x = x.replace(/[^\p{L}\p{N}()\[\]]+/gu, " "); // 保留所有文字（汉字/假名/韩文/拉丁…），只去标点空白
  return x.replace(/\s+/g, " ").trim();
}

const SONG_SIG = new Map(); // track.id → { t:歌名, a:[艺人], al:专辑, d:时长ms }

function songSig(tr) {
  const id = String((tr && tr.id) || "");
  if (id) {
    const hit = SONG_SIG.get(id);
    if (hit) return hit;
  }
  const sig = {
    t: normText(tr && tr.name),
    a: (((tr && tr.artists) || []).map((x) => normText(x && x.name))).filter(Boolean),
    al: normText(tr && tr.album && tr.album.name),
    y: Number((tr && tr.album && tr.album.year) || 0) || 0,
    d: Number((tr && tr.duration) || 0) || 0,
  };
  if (id) {
    SONG_SIG.set(id, sig);
    if (SONG_SIG.size > 4000) SONG_SIG.delete(SONG_SIG.keys().next().value);
  }
  return sig;
}

// 同一首歌？（宁缺毋滥：翻唱、DJ 版、Live 版不合并）
// 1) 歌名（归一化后）必须一样
// 2) 两边都有艺人 → 必须有艺人重合；时长差 ≤3s（差太多 = 另一个版本）
// 3) 有一边没艺人（例如占位曲目）→ 时长差 ≤1.2s
// 专辑不同也算同一首（原专 vs 精选集），留哪条由 albumEarlier 决定
function sameSong(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id && String(a.id) === String(b.id)) return true;
  const x = songSig(a);
  const y = songSig(b);
  if (!x.t || x.t !== y.t) return false;
  const durDiff = x.d && y.d ? Math.abs(x.d - y.d) : -1;
  if (x.a.length && y.a.length) {
    if (!x.a.some((n) => y.a.indexOf(n) >= 0)) return false;
    return durDiff < 0 || durDiff <= 3000;
  }
  return durDiff >= 0 && durDiff <= 1200;
}

// 同一首歌的两个版本里，b 是不是该顶掉 a？专辑年份都已知且 b 更早 → 顶掉
function albumEarlier(a, b) {
  const ya = songSig(a).y;
  const yb = songSig(b).y;
  return !!ya && !!yb && yb < ya;
}

function uniqueBySong(list) {
  const out = [];
  const ids = new Set();
  const buckets = new Map(); // 归一化歌名 → 同名的那些
  for (const tr of list || []) {
    if (!tr) continue;
    const id = String(tr.id || "");
    if (id) {
      if (ids.has(id)) continue;
      ids.add(id);
    }
    const key = songSig(tr).t || "\u0000" + id;
    const bucket = buckets.get(key) || [];
    const dup = bucket.find((x) => sameSong(x, tr));
    if (dup) {
      if (albumEarlier(dup, tr)) {
        const i = out.indexOf(dup);
        if (i >= 0) out[i] = tr;
        bucket[bucket.indexOf(dup)] = tr;
      }
      continue;
    }
    bucket.push(tr);
    buckets.set(key, bucket);
    out.push(tr);
  }
  return out;
}

// 按 id 找收藏记录；找不到就按「同一首歌」找（另一个平台/来源点过赞的那条）
function likedRecordFor(id, snapshot) {
  const all = loadLiked();
  const direct = all.find((r) => String(r.id) === String(id));
  if (direct) return direct;
  const tr = snapshot || KNOWN.get(String(id)) || importSnap(String(id));
  if (!tr) return null;
  return all.find((r) => r.track && sameSong(r.track, tr)) || null;
}

function enc(params) {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])))
    .join("&");
}

async function api(act, params, timeoutMs) {
  const to = typeof timeoutMs === "number" ? Math.min(Math.max(timeoutMs, 1000), 15000) : REQ_TIMEOUT;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), to);
  let res;
  try {
    res = await fetch(API_BASE + act, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Accept: "application/json",
        "User-Agent": UA,
        Referer: SITE,
        Origin: SITE,
      },
      body: enc(params || {}),
      signal: ctrl.signal,
    });
  } catch (e) {
    const msg = act + ": " + ((e && e.message) || e);
    dbg("api " + msg);
    throw fail("unavailable", msg);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    dbg("api " + act + ": HTTP " + res.status);
    throw fail("unavailable", act + ": HTTP " + res.status);
  }
  let json;
  try {
    json = await res.json();
  } catch (e) {
    dbg("api " + act + ": invalid JSON");
    throw fail("unavailable", act + ": invalid JSON");
  }
  if (!json || json.code !== 0) {
    dbg("api " + act + ": code=" + (json && json.code) + " " + ((json && json.msg) || ""));
    throw fail("unavailable", (json && json.msg) || act + " failed");
  }
  return json.data;
}

// id 形如 "myhkw:wy:3465688742"（上游 media_id）
function typeOfId(id) {
  const p = String(id == null ? "" : id).split(":");
  return p.length >= 3 ? p[1] : "";
}

// RAW: id → { media_id, time, sign, minfo, type }（取流/歌词要 time+sign，会过期）
// KNOWN: id → Track（点赞时做元数据快照）
const RAW = new Map();
const KNOWN = new Map();

function rememberRaw(id, raw) {
  RAW.set(id, raw);
  if (RAW.size > 400) RAW.delete(RAW.keys().next().value);
}

function songToTrack(it) {
  const id = String(it.media_id || "");
  if (!id) return null;
  rememberRaw(id, {
    media_id: id,
    time: it.time,
    sign: it.sign,
    minfo: Array.isArray(it.minfo) ? it.minfo : [],
    type: typeOfId(id),
  });
  const tr = {
    id: id,
    name: it.name || "",
    artists: [{ id: "", name: it.artist || "", imageUrl: "" }],
    album: { id: "", name: it.album_name || "", imageUrl: it.pic_url || "" },
    duration: Math.round(Number(it.duration || 0) * 1000),
    url: "",
    unavailable: false,
  };
  // 搜索结果里没有时长/专辑/歌手 id；别把之前记住的完整曲目（歌单导入来的）冲掉
  const prev = KNOWN.get(id);
  if (prev) {
    if (Number(prev.duration || 0) > tr.duration) tr.duration = Number(prev.duration);
    if ((!tr.artists[0].name || !tr.artists[0].id) && prev.artists && prev.artists[0] && prev.artists[0].name) tr.artists = prev.artists;
    if ((!tr.album.name || !tr.album.id) && prev.album && prev.album.name) tr.album = prev.album;
    if (!tr.name && prev.name) tr.name = prev.name;
  }
  KNOWN.set(id, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
  return tr;
}

async function upstreamSearch(type, keyword, page, timeoutMs) {
  return api("search", { platform: "myhkw", type: type, keyword: keyword, page: page, size: PAGE }, timeoutMs || 9000);
}

// 搜索分页状态：上游没给 total（has_more 布尔），而且第一页可能不足 20 条，
// 所以不能靠 offset/PAGE 算页；按 query 记 cursor，下一页跟着上一次返回的条数走。
const searchState = new Map(); // q → { type, page, nextOffset }
const searchType = new Map(); // q → "wy" | "kw"
const seenIds = new Map(); // q → Set<trackId>（翻页去重）
const seenTracks = new Map(); // q → track[]（翻页时按「同一首歌」去重）

export async function search({ query, kind, offset }) {
  kind = kind || "tracks";
  const q = String(query == null ? "" : query).trim();
  const off = Math.max(0, Number(offset) || 0);
  if (!q) return { [kind]: [], more: false };
  if (kind === "artists" || kind === "albums") {
    // 只有 YouTube Music 有歌手/专辑数据；聚合站只有歌
    let list = [];
    try {
      list = kind === "artists" ? await ytmSearchArtists(q, 20) : await ytmSearchAlbums(q, 20);
    } catch (e) {
      dbg("ytm " + kind + ": " + ((e && e.message) || e));
    }
    const res = {};
    res[kind] = list;
    res.more = false;
    return res;
  }
  if (kind !== "tracks") return { [kind]: [], more: false };
  let type = searchType.get(q) || "wy";
  const st = searchState.get(q);
  let page;
  if (off === 0) page = 1;
  else if (st && st.type === type && off === st.nextOffset) page = st.page + 1;
  else page = Math.floor(off / PAGE) + 1;

  let d = null;
  try {
    d = await upstreamSearch(type, q, page);
  } catch (e) {
    dbg("search " + type + " p" + page + " failed: " + ((e && e.message) || e));
  }
  let list = (d && d.list) || [];
  let more = !!(d && d.has_more);

  // 第一页 wy 一条都没有 → 换 kw 再试（两路曲库不完全一样）
  if (off === 0 && list.length === 0 && type === "wy") {
    try {
      d = await upstreamSearch("kw", q, 1);
      list = (d && d.list) || [];
      more = !!(d && d.has_more);
      if (list.length) {
        type = "kw";
        searchType.set(q, "kw");
      }
    } catch (e) {
      dbg("search kw failed: " + ((e && e.message) || e));
    }
  }

  let tracks = [];
  for (const it of list) {
    const tr = songToTrack(it);
    if (tr) tracks.push(tr);
  }
  await fillDurations(tracks);

  // 第一页顺带查 YouTube Music（结构化歌曲：艺人 / 专辑 / 时长），排在聚合站结果前面；
  // 被下架的歌（聚合站没有、YT Music 也没有）才退回 YouTube 视频搜索。
  if (off === 0) {
    let ytm = [];
    try {
      ytm = await ytmSearch(q, 20);
    } catch (e) {
      dbg("ytm search: " + ((e && e.message) || e));
    }
    let ytv = [];
    if (!ytm.length) {
      // YouTube Music 搜不到（没上架的歌）→ 退回 YouTube 视频搜索（标题/频道名）
      try {
        ytv = await ytSearch(q, 10);
      } catch (e) {
        dbg("yt search: " + ((e && e.message) || e));
      }
    }
    if (ytm.length) {
      // YouTube Music 的歌是结构化的（艺人 / 专辑 / 时长）→ 排前面
      tracks = ytm.concat(tracks);
    } else if (ytv.length) {
      // 视频搜索：聚合站命中（艺人名等于查询词之一，或歌名等于查询词）就排后面，否则排前面
      const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
      const artistHit = tracks.some((tr) => {
        const ar = ((tr.artists && tr.artists[0] && tr.artists[0].name) || "").toLowerCase();
        const words = ar.split(/[\s,，、&/+]+/).filter(Boolean);
        return words.some((w) => tokens.indexOf(w) >= 0);
      });
      const nameExact = tracks.some((tr) => String(tr.name || "").toLowerCase().trim() === q.toLowerCase());
      tracks = artistHit || nameExact ? tracks.concat(ytv) : ytv.concat(tracks);
    }
  } else if (ytmState.has(q)) {
    // 翻页：接着问 YouTube Music 要下一页（token 链），排前面
    let ytm = [];
    try {
      ytm = await ytmMore(q, 20);
    } catch (e) {
      dbg("ytm more: " + ((e && e.message) || e));
    }
    if (ytm.length) tracks = ytm.concat(tracks);
  }

  // 去重：同一查询翻页时 YouTube Music / 聚合站可能重复给同一首
  let seen = seenIds.get(q);
  let seenTr = seenTracks.get(q);
  if (!seen || off === 0) {
    seen = new Set();
    seenTr = [];
  }
  // 去重：id 一样的，或者「同一首歌」（跨来源：YouTube Music 一条 + 聚合站一条）
  const fresh = [];
  for (const tr of tracks) {
    if (seen.has(tr.id)) continue;
    if (seenTr.some((x) => sameSong(x, tr))) continue;
    fresh.push(tr);
    seen.add(tr.id);
    seenTr.push(tr);
  }
  while (seenTr.length > 400) seenTr.shift();
  tracks = fresh;
  seenIds.set(q, seen);
  seenTracks.set(q, seenTr);
  if (seenIds.size > 60) seenIds.delete(seenIds.keys().next().value);
  if (seenTracks.size > 60) seenTracks.delete(seenTracks.keys().next().value);

  searchState.set(q, { type: type, page: page, nextOffset: off + tracks.length });
  if (searchState.size > 60) searchState.delete(searchState.keys().next().value);
  return { tracks: tracks, more: (more || ytmState.has(q)) && tracks.length > 0 };
}

// 时长：myhkw 的搜索结果里没有 duration 字段，
// wy 的 id 就是网易云歌曲 id，用网易云公开的 song detail 批量补上（一次请求 20 个）。
async function fillDurations(tracks) {
  const ids = [];
  for (const tr of tracks) {
    const sid = String(tr.id).split(":").pop();
    if (typeOfId(tr.id) === "wy" && /^\d+$/.test(sid)) ids.push(Number(sid));
  }
  if (!ids.length) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch("https://music.163.com/api/v3/song/detail", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": UA,
        Referer: "https://music.163.com/",
      },
      body: "c=" + encodeURIComponent(JSON.stringify(ids.map((id) => ({ id: id })))),
      signal: ctrl.signal,
    });
    if (!res.ok) return;
    const j = await res.json();
    const map = new Map();
    for (const so of (j && j.songs) || []) {
      const dt = Number(so && so.dt);
      if (dt > 0) map.set(String(so.id), dt);
    }
    for (const tr of tracks) {
      const sid = String(tr.id).split(":").pop();
      if (map.has(sid)) tr.duration = map.get(sid);
    }
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

// ===================== YouTube 源（yt-dlp） =====================
// 国内聚合站没有的歌（被下架 / 无版权）走 YouTube：id 形如 "yt:<videoId>"。
// 搜索用 ytsearch（flat playlist，一两秒）；播放取 140(m4a) 直链；
// 点赞下载用 yt-dlp 转成 mp3 再放进保险库（远端就 ssh 送过去）。
const YT_PREFIX = "yt:";
const YTDLP_PLACES = ["/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp", "/usr/bin/yt-dlp", "yt-dlp"];
const NODE_PLACES = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"];
const FFMPEG_PLACES = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"];
let YTDLP = "";
let NODE_BIN = "";
let FFMPEG = "";

function ytVideoId(id) {
  const s = String(id == null ? "" : id);
  return s.indexOf(YT_PREFIX) === 0 ? s.slice(YT_PREFIX.length) : "";
}

async function probeProgram(places, flag) {
  for (const p of places) {
    let proc;
    try {
      proc = host.spawn(p, [flag]);
    } catch (e) {
      continue;
    }
    try {
      proc.closeStdin();
    } catch (e) {}
    try {
      while ((await proc.readLine()) !== null) {}
      if ((await proc.wait()) === 0) return p;
    } catch (e) {}
  }
  return "";
}

async function ytTools() {
  if (!YTDLP) YTDLP = await probeProgram(YTDLP_PLACES, "--version");
  if (!NODE_BIN) NODE_BIN = await probeProgram(NODE_PLACES, "--version");
  if (!FFMPEG) FFMPEG = await probeProgram(FFMPEG_PLACES, "-version");
  return { ytdlp: YTDLP, node: NODE_BIN, ffmpeg: FFMPEG };
}

// cookies：优先设置里的 ytCookies；否则用同级 youtube-music 插件导出的 cookies.txt
function ytCookies() {
  try {
    const s = String(host.setting("ytCookies") || "").trim();
    if (s) return s;
  } catch (e) {}
  const dd = String(host.dataDir || host.dir || "");
  const parent = dd.replace(/[\\/][^\\/]+[\\/]?$/, "");
  return parent ? parent + "/youtube-music/cookies.txt" : "";
}

// 跑一次 yt-dlp，返回 { code, out, err }；带 cookies 失败且报 cookie 错时自动不带重试。
async function ytRun(args, timeoutMs) {
  const tools = await ytTools();
  if (!tools.ytdlp) throw fail("setup", "没找到 yt-dlp（brew install yt-dlp 或 pip install yt-dlp）");
  const base = ["--no-warnings", "--no-playlist"];
  if (tools.node) base.push("--js-runtimes", "node:" + tools.node);
  const ck = ytCookies();
  const once = async (withCk) => {
    const a = base.concat(withCk && ck ? ["--cookies", ck] : [], args);
    const proc = host.spawn(tools.ytdlp, a);
    const out = [];
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      try {
        proc.kill();
      } catch (e) {}
    }, Math.max(2000, timeoutMs || 20000));
    try {
      for (;;) {
        const line = await proc.readLine();
        if (line === null || line === undefined) break;
        out.push(line);
      }
    } finally {
      clearTimeout(timer);
    }
    const code = await proc.wait();
    let err = "";
    try {
      err = String((await proc.errorOutput()) || "");
    } catch (e) {}
    return { code: code, out: out, err: err, killed: killed };
  };
  let r = await once(true);
  // 只有 cookies 文件本身读不了才去掉 cookies 重试；别把 bot 校验的提示当成 cookie 问题
  if (r.code !== 0 && ck && /(Netscape|unable to open|no such file|cookies file)/i.test(r.err)) r = await once(false);
  return r;
}

function ytTrack(vid, title, channel, dur) {
  const tid = YT_PREFIX + vid;
  const tr = {
    id: tid,
    name: String(title || vid).replace(/\s+/g, " ").trim(),
    artists: [{ id: "", name: String(channel || "YouTube").replace(/\s+/g, " ").trim(), imageUrl: "" }],
    album: { id: "", name: "YouTube", imageUrl: "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg" },
    duration: Math.round((Number(dur) || 0) * 1000),
    url: "",
    unavailable: false,
  };
  KNOWN.set(tid, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
  return tr;
}

// YouTube Music（music.youtube.com）结构化数据：搜索 / 歌手页 / 专辑页。
// 匿名就能用（WEB_REMIX 客户端），不需要登录。
const YTM_CLIENT = { clientName: "WEB_REMIX", clientVersion: "1.20250101.01.00", hl: "zh-CN", gl: "US" };
const YTM_SONGS = "EgWKAQIIAWoMEA4QChADEAQQCRAF"; // 搜索过滤：歌曲
const YTM_ARTISTS = "EgWKAQIgAWoMEA4QChADEAQQCRAF"; // 搜索过滤：歌手
const YTM_ALBUMS = "EgWKAQIYAWoMEA4QChADEAQQCRAF"; // 搜索过滤：专辑

function ytmFind(node, key, acc) {
  if (Array.isArray(node)) {
    for (const x of node) ytmFind(x, key, acc);
  } else if (node && typeof node === "object") {
    for (const k of Object.keys(node)) {
      if (k === key) acc.push(node[k]);
      ytmFind(node[k], key, acc);
    }
  }
  return acc;
}

function ytmRuns(col) {
  const t = ((col || {}).musicResponsiveListItemFlexColumnRenderer || {}).text || {};
  return (t.runs || []).map((x) => String(x.text == null ? "" : x.text));
}

function ytmTextRuns(o) {
  return ((o || {}).runs || []).map((x) => String(x.text == null ? "" : x.text)).join("").trim();
}

function ytmDurationMs(s) {
  const p = String(s || "").split(":").map((x) => Number(x));
  if (!p.length || p.some((x) => !isFinite(x))) return 0;
  let sec = 0;
  for (const x of p) sec = sec * 60 + x;
  return Math.round(sec * 1000);
}

// node 里最大的一张缩略图（thumbnails 是 [{url,width,height},...] 的若干数组）
function ytmThumbs(node) {
  let best = "";
  let bestW = -1;
  for (const list of ytmFind(node, "thumbnails", [])) {
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      const w = Number((t || {}).width) || 0;
      if (t && t.url && w >= bestW) {
        bestW = w;
        best = String(t.url);
      }
    }
  }
  return best;
}

// 一行的所有文本 run（flexColumns + fixedColumns；不同页面列布局不一样，所以按内容找）
function ytmRowParts(row) {
  const runs = [];
  for (const c of row.flexColumns || []) {
    const t = ((c || {}).musicResponsiveListItemFlexColumnRenderer || {}).text || {};
    for (const x of t.runs || []) runs.push(x);
  }
  for (const c of row.fixedColumns || []) {
    const t = ((c || {}).musicResponsiveListItemFixedColumnRenderer || {}).text || {};
    for (const x of t.runs || []) runs.push(x);
  }
  return runs;
}

function ytmRunNav(x) {
  const be = ((x || {}).navigationEndpoint || {}).browseEndpoint || {};
  const cfg = ((be.browseEndpointContextSupportedConfigs || {}).browseEndpointContextMusicConfig) || {};
  return { id: String(be.browseId || ""), type: String(cfg.pageType || "") };
}

function ytmTrack(vid, title, artists, album, durMs) {
  const tid = YT_PREFIX + vid;
  const tr = {
    id: tid,
    name: title,
    artists: artists,
    album: album,
    duration: durMs || 0,
    url: "",
    unavailable: false,
  };
  KNOWN.set(tid, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
  return tr;
}

// 一行 → track：歌名 = 第 1 列；艺人 = 带 browseId(UC…) 的 run；专辑 = 带 MPREb_ 的 run；时长 = m:ss 的 run。
// 搜索结果 / 歌手页「热门歌曲」/ 专辑页曲目都能用；缺的字段用 ctx 补（歌手页、专辑页）。
function ytmRowTrack(row, ctx) {
  const fc = row.flexColumns || [];
  if (!fc.length) return null;
  const title = ytmRuns(fc[0]).join("").trim();
  if (!title) return null;
  let vid = "";
  try {
    vid = String(row.playlistItemData.videoId || "");
  } catch (e) {}
  if (!vid) {
    try {
      vid = String(row.navigationEndpoint.watchEndpoint.videoId || "");
    } catch (e) {}
  }
  if (!vid) {
    const r0 = (((((fc[0] || {}).musicResponsiveListItemFlexColumnRenderer || {}).text || {}).runs) || []);
    for (const x of r0) {
      try {
        const v = String(x.navigationEndpoint.watchEndpoint.videoId || "");
        if (v) {
          vid = v;
          break;
        }
      } catch (e) {}
    }
  }
  if (!vid) return null;

  const artists = [];
  const seenA = {};
  let album = null;
  let dur = 0;
  for (const x of ytmRowParts(row)) {
    const tx = String(x.text == null ? "" : x.text).trim();
    const nav = ytmRunNav(x);
    if (nav.type === "MUSIC_PAGE_TYPE_ARTIST" || (nav.id.indexOf("UC") === 0 && nav.id.length >= 20)) {
      if (nav.id && !seenA[nav.id]) {
        seenA[nav.id] = 1;
        artists.push({ id: nav.id, name: tx, imageUrl: "" });
      }
      continue;
    }
    if (nav.type === "MUSIC_PAGE_TYPE_ALBUM" || nav.id.indexOf("MPREb_") === 0) {
      if (!album && tx) album = { id: nav.id, name: tx, imageUrl: "" };
      continue;
    }
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(tx)) dur = ytmDurationMs(tx);
  }
  const cover = ytmThumbs(row) || "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg";
  const outArtists = artists.length ? artists : (ctx && ctx.artists) || [{ id: "", name: "YouTube", imageUrl: "" }];
  const outAlbum = album || (ctx && ctx.album) || { id: "", name: "", imageUrl: "" };
  if (!outAlbum.imageUrl) outAlbum.imageUrl = cover;
  return ytmTrack(vid, title, outArtists, outAlbum, dur);
}

async function ytmApi(endpoint, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch("https://music.youtube.com/youtubei/v1/" + endpoint + "?prettyPrint=false", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": UA,
        origin: "https://music.youtube.com",
        "x-origin": "https://music.youtube.com",
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error("ytm " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function ytmToken(r) {
  for (const c of ytmFind(r, "nextContinuationData", [])) {
    if (c && c.continuation) return String(c.continuation);
  }
  return "";
}

function ytmParse(r, limit) {
  const rows = ytmFind(r, "musicResponsiveListItemRenderer", []);
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const tr = ytmRowTrack(row, null);
    if (!tr || seen.has(tr.id)) continue;
    seen.add(tr.id);
    out.push(tr);
    if (out.length >= limit) break;
  }
  return { tracks: out, token: ytmToken(r) };
}

// 不碰翻页状态的一次性搜索：只要第一条（Spotify 曲目映射用）
async function ytmTopTrack(q) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: q, params: YTM_SONGS });
  const p = ytmParse(r, 1);
  return p.tracks[0] || null;
}

// 每个查询的 YouTube Music 翻页 token（下一页靠它，一次 20 条）
const ytmState = new Map();

async function ytmSearch(query, limit) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: query, params: YTM_SONGS });
  const p = ytmParse(r, limit);
  if (p.token) {
    ytmState.set(query, p.token);
    if (ytmState.size > 30) ytmState.delete(ytmState.keys().next().value);
  } else {
    ytmState.delete(query);
  }
  return p.tracks;
}

async function ytmMore(query, limit) {
  const token = ytmState.get(query);
  if (!token) return [];
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, continuation: token });
  const p = ytmParse(r, limit);
  if (p.token) ytmState.set(query, p.token);
  else ytmState.delete(query);
  return p.tracks;
}

function ytmBrowseId(row, prefix) {
  let id = "";
  try {
    id = String(row.navigationEndpoint.browseEndpoint.browseId || "");
  } catch (e) {}
  if (id && (!prefix || id.indexOf(prefix) === 0)) return id;
  for (const x of ytmRowParts(row)) {
    const nav = ytmRunNav(x);
    if (nav.id && (!prefix || nav.id.indexOf(prefix) === 0)) return nav.id;
  }
  return "";
}

async function ytmSearchArtists(query, limit) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: query, params: YTM_ARTISTS });
  const out = [];
  const seen = new Set();
  for (const row of ytmFind(r, "musicResponsiveListItemRenderer", [])) {
    const fc = row.flexColumns || [];
    if (!fc.length) continue;
    const name = ytmRuns(fc[0]).join("").trim();
    const id = ytmBrowseId(row, "UC");
    if (!name || !id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id: id, name: name, imageUrl: ytmThumbs(row) });
    if (out.length >= limit) break;
  }
  return out;
}

async function ytmSearchAlbums(query, limit) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: query, params: YTM_ALBUMS });
  const out = [];
  const seen = new Set();
  for (const row of ytmFind(r, "musicResponsiveListItemRenderer", [])) {
    const fc = row.flexColumns || [];
    if (!fc.length) continue;
    const name = ytmRuns(fc[0]).join("").trim();
    const id = ytmBrowseId(row, "MPREb_");
    if (!name || !id || seen.has(id)) continue;
    seen.add(id);
    const artists = [];
    let released = "";
    for (const x of ytmRowParts(row)) {
      const tx = String(x.text == null ? "" : x.text).trim();
      const nav = ytmRunNav(x);
      if (nav.id.indexOf("UC") === 0 && nav.id.length >= 20) artists.push({ id: nav.id, name: tx, imageUrl: "" });
      else if (/^\d{4}年?$/.test(tx)) released = tx;
    }
    out.push({ id: id, name: name, imageUrl: ytmThumbs(row), artists: artists, released: released });
    if (out.length >= limit) break;
  }
  return ytmSortAlbums(out);
}

function ytmHeader(r) {
  for (const k of ["musicResponsiveHeaderRenderer", "musicImmersiveHeaderRenderer", "musicDetailHeaderRenderer", "musicVisualHeaderRenderer"]) {
    const h = ytmFind(r, k, []);
    if (h.length) return h[0];
  }
  return null;
}

function ytmDecParams(be) {
  // JSON 里的 params 是 URL 编码过的（ggM…%3D），传回服务端前要 decode
  const p = (be || {}).params;
  if (!p) return "";
  try {
    return decodeURIComponent(String(p));
  } catch (e) {
    return String(p);
  }
}

function ytmGridAlbums(r, me) {
  const out = [];
  for (const g of ytmFind(r, "gridRenderer", [])) {
    for (const it of g.items || []) {
      const two = (it || {}).musicTwoRowItemRenderer;
      if (!two) continue;
      const be = (two.navigationEndpoint || {}).browseEndpoint || {};
      const id = String(be.browseId || "");
      if (id.indexOf("MPREb_") !== 0) continue;
      const m = ytmTextRuns(two.subtitle).match(/\d{4}/);
      out.push({
        id: id,
        name: ytmTextRuns(two.title),
        imageUrl: ytmThumbs(two),
        artists: [me],
        released: m ? m[0] : "",
      });
    }
  }
  return out;
}

function ytmYear(a) {
  const m = String((a || {}).released || "").match(/\d{4}/);
  return m ? Number(m[0]) : 0;
}

// 按发行年份倒序（没年份的排最后）
function ytmSortAlbums(list) {
  return list
    .map((a, i) => ({ a: a, i: i }))
    .sort((x, y) => ytmYear(y.a) - ytmYear(x.a) || x.i - y.i)
    .map((x) => x.a);
}

// 歌手页：名字 / 头像 + 全部歌曲（带时长）+ 全部专辑（专辑 + 单曲/EP）
export async function artist({ id }) {
  const bid = String(id == null ? "" : id).trim();
  if (!bid) throw fail("unavailable", "没有歌手 id");
  if (neArNum(bid)) return neArtistPage(bid);
  const r = await ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: bid });
  const header = ytmHeader(r);
  const name = header ? ytmTextRuns(header.title) : "";
  const me = { id: bid, name: name || bid, imageUrl: header ? ytmThumbs(header) : "" };
  me.following = loadFollowed().some((a) => a.id === bid);
  if (me.name && me.name !== bid) ARTIST_INFO.set(bid, { id: bid, name: me.name, imageUrl: me.imageUrl });
  const ctx = { artists: [me], album: null };

  // 首页只有 5 首「热门歌曲」；shelf 的 bottomEndpoint 才是完整歌曲列表（一首带时长）
  let homeTracks = [];
  let songsEp = null;
  for (const s of ytmFind(r, "musicShelfRenderer", [])) {
    const got = [];
    for (const row of ytmFind(s, "musicResponsiveListItemRenderer", [])) {
      const tr = ytmRowTrack(row, ctx);
      if (tr) got.push(tr);
    }
    if (!got.length) continue;
    if (!homeTracks.length) homeTracks = got.slice(0, 12);
    const be = (((s.bottomEndpoint || {}).browseEndpoint) || {});
    if (!songsEp && be.browseId) songsEp = { browseId: String(be.browseId), params: ytmDecParams(be) };
    if (homeTracks.length && songsEp) break;
  }

  // 专辑货架 header 的「更多」→ discography 页（专辑一个参数、单曲和迷你专辑另一个参数）
  const discoEps = [];
  for (const c of ytmFind(r, "musicCarouselShelfRenderer", [])) {
    const h = (((c || {}).header || {}).musicCarouselShelfBasicHeaderRenderer) || {};
    const btn = ((h.moreContentButton || {}).buttonRenderer) || {};
    const be = (((btn.navigationEndpoint || {}).browseEndpoint) || {});
    const dbid = String(be.browseId || "");
    const params = ytmDecParams(be);
    if (dbid.indexOf("MPAD") !== 0) continue;
    if (discoEps.some((e) => e.browseId === dbid && e.params === params)) continue;
    discoEps.push({ browseId: dbid, params: params });
  }

  const jobs = [];
  jobs.push(songsEp ? ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: songsEp.browseId, params: songsEp.params }) : Promise.resolve(null));
  for (const ep of discoEps) jobs.push(ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: ep.browseId, params: ep.params }));
  let results = [];
  try {
    results = await Promise.all(jobs.map((p) => p.catch((e) => (dbg("artist sub: " + ((e && e.message) || e)), null))));
  } catch (e) {
    dbg("artist sub: " + ((e && e.message) || e));
  }

  // 歌曲：完整列表（最多 100 首），带时长
  let tracks = [];
  const songsRes = results[0];
  if (songsRes) {
    const seen = new Set();
    for (const row of ytmFind(songsRes, "musicResponsiveListItemRenderer", [])) {
      const tr = ytmRowTrack(row, ctx);
      if (!tr || seen.has(tr.id)) continue;
      seen.add(tr.id);
      tracks.push(tr);
      if (tracks.length >= 100) break;
    }
  }
  if (!tracks.length) tracks = homeTracks;

  // 专辑：discography 网格（全部），失败就退回首页货架
  const albums = [];
  const seenAlb = new Set();
  for (const res of results.slice(1)) {
    if (!res) continue;
    for (const a of ytmGridAlbums(res, me)) {
      if (seenAlb.has(a.id)) continue;
      seenAlb.add(a.id);
      albums.push(a);
    }
  }
  if (!albums.length) {
    for (const c of ytmFind(r, "musicCarouselShelfRenderer", [])) {
      for (const it of c.contents || []) {
        const two = (it || {}).musicTwoRowItemRenderer;
        if (!two) continue;
        const be = (two.navigationEndpoint || {}).browseEndpoint || {};
        const aid = String(be.browseId || "");
        if (aid.indexOf("MPREb_") !== 0 || seenAlb.has(aid)) continue;
        seenAlb.add(aid);
        const m = ytmTextRuns(two.subtitle).match(/\d{4}/);
        albums.push({
          id: aid,
          name: ytmTextRuns(two.title),
          imageUrl: ytmThumbs(two),
          artists: [me],
          released: m ? m[0] : "",
        });
      }
    }
  }
  return { artist: me, tracks: tracks, albums: ytmSortAlbums(albums) };
}

// 专辑页：专辑信息 + 曲目（这一页的时长在 fixedColumns 里）
export async function album({ id }) {
  const bid = String(id == null ? "" : id).trim();
  if (!bid) throw fail("unavailable", "没有专辑 id");
  if (neAlNum(bid)) return neAlbumPage(bid);
  const r = await ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: bid });
  const header = ytmHeader(r);
  const name = header ? ytmTextRuns(header.title) : "";
  // 专辑页 header 里有两张图：thumbnail（专辑封面）+ straplineThumbnail（歌手头像）→ 只要封面
  const image = header ? ytmThumbs(header.thumbnail || null) || ytmThumbs(header) : "";
  // 0.6.x 曾把歌手头像当成专辑封面写进点赞快照，这里顺手修正
  try {
    if (image) {
      const lk = loadLiked();
      let ch = false;
      for (const rec of lk) {
        const t = rec && rec.track;
        if (t && t.album && t.album.id === bid && t.album.imageUrl !== image) {
          t.album.imageUrl = image;
          ch = true;
        }
      }
      if (ch) saveLiked(lk);
    }
  } catch (e) {}
  const artists = [];
  const seenA = {};
  let released = "";
  const runs = [];
  if (header) {
    for (const list of ytmFind(header, "runs", [])) {
      for (const x of list || []) runs.push(x);
    }
  }
  for (const x of runs) {
    const tx = String(x.text == null ? "" : x.text).trim();
    const nav = ytmRunNav(x);
    if (nav.id.indexOf("UC") === 0 && nav.id.length >= 20) {
      if (!seenA[nav.id]) {
        seenA[nav.id] = 1;
        artists.push({ id: nav.id, name: tx, imageUrl: "" });
      }
    } else if (/^\d{4}年?$/.test(tx)) {
      released = tx;
    }
  }
  const al = { id: bid, name: name || bid, imageUrl: image, artists: artists, released: released };
  const tracks = [];
  const seen = new Set();
  for (const s of ytmFind(r, "musicShelfRenderer", [])) {
    for (const row of ytmFind(s, "musicResponsiveListItemRenderer", [])) {
      const tr = ytmRowTrack(row, { artists: artists, album: al });
      if (!tr || seen.has(tr.id)) continue;
      seen.add(tr.id);
      tracks.push(tr);
    }
  }
  return { album: al, tracks: tracks };
}

async function ytSearch(query, limit) {
  const r = await ytRun(
    ["--flat-playlist", "--skip-download", "--print", "%(id)s\t%(title)s\t%(channel)s\t%(duration)s", "ytsearch" + limit + ":" + query],
    9000
  );
  if (r.code !== 0) {
    dbg("yt search failed: " + String(r.err).slice(-160));
    return [];
  }
  const out = [];
  for (const line of r.out) {
    const p = String(line).split("\t");
    const vid = p[0] || "";
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(vid)) continue;
    out.push(ytTrack(vid, p[1], p[2], p[3]));
  }
  return out;
}

// 直链会被 googlevideo 403（TV 客户端签的链接要带 range 参数），
// 所以播放改成先用 yt-dlp 落到本机缓存文件，返回 file:// 让 App 直接播。
const YT_FILES = new Map(); // videoId → 本地缓存文件

function ytCacheDir() {
  return String(host.dataDir || host.dir || ".") + "/yt-cache";
}

function fileURL(p) {
  const parts = String(p).split("/");
  return "file://" + parts.map((s, i) => (i === 0 ? s : encodeURIComponent(s))).join("/");
}

async function runScript(cmd, args, timeoutMs) {
  const proc = host.spawn(cmd, args);
  const out = [];
  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch (e) {}
  }, Math.max(2000, timeoutMs || 25000));
  try {
    for (;;) {
      const line = await proc.readLine();
      if (line === null || line === undefined) break;
      out.push(line);
    }
  } finally {
    clearTimeout(timer);
  }
  const code = await proc.wait();
  let err = "";
  try {
    err = String((await proc.errorOutput()) || "");
  } catch (e) {}
  return { code: code, out: out, err: err };
}

async function ytPlayable(videoId) {
  const cached = YT_FILES.get(videoId);
  if (cached) return { url: fileURL(cached), type: "m4a", quality: "high" };
  const tools = await ytTools();
  if (!tools.ytdlp) throw fail("setup", "没找到 yt-dlp（brew install yt-dlp）");
  const out = ytCacheDir() + "/" + videoId + ".m4a";
  const r = await runScript("bin/yt-get.sh", [out, videoId, ytCookies(), tools.ytdlp, tools.node, tools.ffmpeg, "m4a"], 22000);
  if (r.code !== 0) {
    const why = (r.out && r.out.length ? r.out[r.out.length - 1] : "") || r.err;
    throw fail("unavailable", "YouTube 取流失败: " + String(why).slice(0, 160));
  }
  if (YT_FILES.size > 60) YT_FILES.delete(YT_FILES.keys().next().value);
  YT_FILES.set(videoId, out);
  return { url: fileURL(out), type: "m4a", quality: "high" };
}

// 搜索框下拉建议：只需快（wy 单路、4s 超时）
export async function suggest({ query } = {}) {
  const q = String(query == null ? "" : query).trim();
  if (!q) return [];
  try {
    const d = await upstreamSearch("wy", q, 1, 4000);
    const list = (d && d.list) || [];
    const out = [];
    for (const it of list) {
      const nm = String((it && it.name) || "").trim();
      if (!nm) continue;
      const ar = String((it && it.artist) || "").trim();
      out.push(ar ? nm + " - " + ar : nm);
      if (out.length >= 8) break;
    }
    return out;
  } catch (e) {
    return [];
  }
}

// 用收藏快照（歌名 + 艺人）重新搜一次，拿新的 time/sign。
// time/sign 会过期，所以播放/下载收藏歌时要能刷新。
async function findRaw(id, force) {
  if (ytVideoId(id) || String(id).indexOf("sp:") === 0) return null;
  if (!force) {
    const r = RAW.get(id);
    if (r) return r;
  }
  const rec = loadLiked().find((r) => r.id === id);
  let tr = rec && rec.track;
  if (!tr || !tr.name) tr = importSnap(id);
  if (!tr || !tr.name) return null;
  const ar = (tr.artists && tr.artists[0] && tr.artists[0].name) || "";
  const kw = (tr.name + " " + ar).trim();
  const ty = typeOfId(id);
  for (const t2 of [ty, ty === "wy" ? "kw" : "wy"]) {
    if (!t2) continue;
    for (let p = 1; p <= 2; p++) {
      let d;
      try {
        d = await upstreamSearch(t2, kw, p);
      } catch (e) {
        continue;
      }
      const list = (d && d.list) || [];
      for (const it of list) {
        if (String(it.media_id) === id) {
          songToTrack(it);
          return RAW.get(id);
        }
      }
      if (!d || !d.has_more) break;
    }
  }
  return null;
}

async function getPlayable(id) {
  const key = String(id == null ? "" : id);
  const vid = ytVideoId(key);
  if (vid) return ytPlayable(vid);
  if (key.indexOf("sp:") === 0) {
    const rec0 = loadLiked().find((r) => r.id === key);
    const tr0 = KNOWN.get(key) || (rec0 && rec0.track) || importSnap(key);
    const sv = await spResolveVid(key, tr0);
    if (!sv) throw fail("unavailable", "YouTube Music 上没搜到这首歌");
    return ytPlayable(sv);
  }
  let raw = RAW.get(key);
  if (!raw) raw = await findRaw(key, false);
  if (!raw) {
    // 聚合站没有这首歌（导入的网易云歌单里常见）→ 退一步用 YouTube 搜同名曲
    const rec = loadLiked().find((r) => r.id === key);
    const tr = importSnap(key) || (rec && rec.track);
    const nm = tr && tr.name ? (tr.name + " " + ((tr.artists && tr.artists[0] && tr.artists[0].name) || "")).trim() : "";
    if (nm) {
      let hit = null;
      try {
        hit = await ytmTopTrack(nm);
      } catch (e) {}
      const hv = hit ? ytVideoId(hit.id) : "";
      if (hv) return ytPlayable(hv);
    }
    throw fail("unavailable", "找不到这首歌的取流信息，请重新搜索一次");
  }
  const q = { platform: "myhkw", songid: raw.media_id, format: "mp3", bitrate: "" };
  let d;
  try {
    d = await api("getUrl", { ...q, time: raw.time, sign: raw.sign }, 12000);
  } catch (e) {
    const again = await findRaw(key, true);
    if (!again) throw e;
    d = await api("getUrl", { ...q, time: again.time, sign: again.sign }, 12000);
  }
  if (!d || !d.url) throw fail("unavailable", "没拿到播放地址");

  // 网易云 VIP 歌：聚合站给的可能只是 30s 试听（HEAD 看总字节数，和时长对不上就是试听）
  const recL = (loadLiked().find((r) => r.id === key) || {}).track || null;
  let tr0 = null;
  let dur0 = 0;
  for (const c of [KNOWN.get(key), importSnap(key), recL]) {
    const dd = c ? Number(c.duration || 0) : 0;
    if (dd > dur0) {
      dur0 = dd;
      tr0 = c;
    }
  }
  if (!tr0) tr0 = KNOWN.get(key) || importSnap(key) || recL;
  if (dur0 >= 90000) {
    const total = await streamTotalBytes(d.url);
    if (looksTrial(total, dur0)) {
      dbg("trial " + key + " total=" + total + " dur=" + dur0);
      try {
        const kw = await kwPlayableFor(key, tr0);
        if (kw) return kw;
      } catch (e) {
        dbg("kw fallback: " + ((e && e.message) || e));
      }
      try {
        const nm = (tr0 && tr0.name ? tr0.name : "") + " " + ((tr0 && tr0.artists && tr0.artists[0] && tr0.artists[0].name) || "");
        if (nm.trim()) {
          const hit = await ytmTopTrack(nm.trim());
          const hv = hit ? ytVideoId(hit.id) : "";
          if (hv) return await ytPlayable(hv);
        }
      } catch (e) {
        dbg("trial ytm fallback: " + ((e && e.message) || e));
      }
    }
  }
  return { url: d.url, type: d.format || "mp3", quality: "standard" };
}

// 只看文件总字节（Range 0-1 → content-range 的 total），拿不到给 0
async function streamTotalBytes(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, { headers: { range: "bytes=0-1" }, signal: ctrl.signal });
    if (r.status !== 200 && r.status !== 206) return 0;
    const cr = r.headers.get("content-range") || "";
    const m = /\/(\d+)\s*$/.exec(cr);
    if (m) return Number(m[1]) || 0;
    return Number(r.headers.get("content-length") || 0) || 0;
  } catch (e) {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}

// 总字节 / 秒数 < 8KB（≈64kbps）且时长 > 90s ⇒ 30s 试听片段（正常 mp3 128~320kbps）
function looksTrial(total, durMs) {
  const sec = Number(durMs || 0) / 1000;
  if (!total || !sec || sec < 90) return false;
  return total / sec < 8000;
}

// 换成酷我源的同名原曲（酷我那条是完整版）：搜索 kw → 名字/艺人/时长对得上 → getUrl → 验不是试听
async function kwPlayableFor(key, tr0) {
  const tr = tr0 || KNOWN.get(key) || importSnap(key) || null;
  if (!tr || !tr.name) return null;
  const q = (tr.name + " " + ((tr.artists && tr.artists[0] && tr.artists[0].name) || "")).trim();
  const d = await upstreamSearch("kw", q, 1, 9000);
  for (const it of (d && d.list) || []) {
    const cand = songToTrack(it);
    if (!cand || !sameSong(cand, tr)) continue;
    const r = await api("getUrl", { platform: "myhkw", songid: cand.id, format: "mp3", bitrate: "", time: it.time, sign: it.sign }, 12000);
    if (!r || !r.url) continue;
    const total = await streamTotalBytes(r.url);
    if (total && looksTrial(total, tr.duration)) continue;
    dbg("kw instead of wy for " + key + " → " + cand.id);
    return { url: r.url, type: r.format || "mp3", quality: "standard" };
  }
  return null;
}

export async function lyrics({ id }) {
  const key = String(id == null ? "" : id);
  if (ytVideoId(key)) return { lrc: "" };
  let raw = RAW.get(key) || (await findRaw(key, false));
  if (!raw) return { lrc: "" };
  try {
    const d = await api("getLyric", { platform: "myhkw", songid: raw.media_id, time: raw.time, sign: raw.sign }, 8000);
    const lrc = typeof d === "string" ? d : (d && (d.lrc || d.lyric)) || "";
    return { lrc: lrc };
  } catch (e) {
    return { lrc: "" };
  }
}

// ===================== 我的收藏（统一清单 + 点赞自动下载） =====================
const LIKED_KEY = "liked";
const DL_CONCURRENCY = 1;

function loadLiked() {
  try {
    const v = host.storage.get(LIKED_KEY);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function saveLiked(list) {
  try {
    host.storage.set(LIKED_KEY, list);
  } catch (e) {}
}

export function liked({ offset } = {}) {
  const off = Math.max(0, Number(offset) || 0);
  // 同一首歌来自两个平台时只留一条（优先留已经下载好的那条）
  const recs = loadLiked().slice();
  const ordered = recs.filter((r) => r && r.status === "downloaded").concat(recs.filter((r) => !r || r.status !== "downloaded"));
  const all = uniqueBySong(ordered.map((r) => r && r.track));
  const page = all.slice(off, off + PAGE);
  return { tracks: page, more: off + PAGE < all.length };
}

export function isLiked({ ids } = {}) {
  const recs = loadLiked();
  const set = new Set(recs.map((r) => String(r.id)));
  const out = {};
  for (const id of Array.isArray(ids) ? ids : []) {
    const k = String(id);
    if (set.has(k)) {
      out[k] = true;
      continue;
    }
    // 这首歌在另一个平台/来源已经点过赞 → 也算已赞（同一首歌只有一条收藏）
    const tr = KNOWN.get(k) || importSnap(k);
    out[k] = !!(tr && recs.some((r) => r.track && sameSong(r.track, tr)));
  }
  return out;
}

// ===================== 关注的歌手（收藏歌手 → 侧栏入口 = 他的点赞歌单） =====================
// App 的侧栏把插件 `playlists()` 里 mine:true 的条目列在 "My Playlists" 下，
// 所以每位关注的歌手做成一个虚拟歌单（id = "artist:<browseId>"），点开就是该歌手名下我点过赞的歌。
const FOLLOW_KEY = "followed";
const ARTIST_PL = "artist:";
const ARTIST_INFO = new Map(); // browseId → {id,name,imageUrl}

function loadFollowed() {
  try {
    const v = host.storage.get(FOLLOW_KEY);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function saveFollowed(list) {
  try {
    host.storage.set(FOLLOW_KEY, list);
  } catch (e) {}
}

function nameKey(s) {
  return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, "");
}

// 某歌手名下我点过赞的歌：先按歌手 id（YouTube 的 UC…）匹配，再按名字兜底（聚合站的歌没 id）
export function likedByArtist(ar) {
  const id = String((ar || {}).id || "");
  const nk = nameKey((ar || {}).name);
  const out = [];
  for (const r of loadLiked()) {
    const tr = (r || {}).track;
    if (!tr) continue;
    const arts = Array.isArray(tr.artists) ? tr.artists : [];
    const hit = arts.some((a) => (id && String((a || {}).id || "") === id) || (nk && nameKey((a || {}).name) === nk));
    if (hit) out.push(tr);
  }
  return uniqueBySong(out);
}

export async function followArtist({ id, on } = {}) {
  const aid = String(id == null ? "" : id).trim();
  if (!aid) throw fail("unavailable", "没有歌手 id");
  const list = loadFollowed();
  const i = list.findIndex((a) => a.id === aid);
  if (!on) {
    if (i >= 0) {
      list.splice(i, 1);
      saveFollowed(list);
    }
    return;
  }
  if (i >= 0) return;
  let info = ARTIST_INFO.get(aid) || null;
  if (!info || !info.name || info.name === aid) {
    try {
      const r = await ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: aid });
      const header = ytmHeader(r);
      info = {
        id: aid,
        name: (header && ytmTextRuns(header.title)) || (info && info.name) || aid,
        imageUrl: (header && ytmThumbs(header)) || (info && info.imageUrl) || "",
      };
    } catch (e) {
      if (!info) info = { id: aid, name: aid, imageUrl: "" };
    }
  }
  list.unshift({ id: aid, name: info.name, imageUrl: info.imageUrl || "" });
  saveFollowed(list);
  ARTIST_INFO.set(aid, info);
}

// 侧栏 "My Playlists"：每位关注的歌手 + 每个导入的歌单
export async function playlists() {
  const out = [];
  for (const a of loadFollowed()) {
    out.push({
      id: ARTIST_PL + a.id,
      name: a.name || a.id,
      imageUrl: a.imageUrl || "",
      mine: true,
      trackCount: likedByArtist(a).length,
    });
  }
  for (const ref of importRefs()) {
    const meta = await importMeta(ref);
    out.push({
      id: ref.pid,
      name: meta.name || ref.title || ref.sid,
      imageUrl: meta.imageUrl || "",
      mine: true,
      trackCount: meta.count || 0,
    });
  }
  return out;
}

// 点开侧栏里的歌手 = 他名下我点赞过的歌；点开导入歌单 = 那个平台的曲目
export async function playlist({ id } = {}) {
  const pid = String(id == null ? "" : id);
  if (pid.indexOf(ARTIST_PL) === 0) {
    const aid = pid.slice(ARTIST_PL.length);
    const ar = loadFollowed().find((a) => a.id === aid) || { id: aid, name: "" };
    const tracks = likedByArtist(ar);
    return {
      id: pid,
      name: ar.name || aid,
      imageUrl: ar.imageUrl || "",
      mine: true,
      trackCount: tracks.length,
      tracks: tracks,
    };
  }
  if (pid.indexOf(IMPORT_PL) === 0) {
    if (impHidden().indexOf(pid) >= 0) throw fail("unavailable", "没有这个歌单");
    return importPlaylist(pid);
  }
  throw fail("unavailable", "没有这个歌单");
}

// 侧栏里右键删除这些虚拟歌单 = 取消关注（导入歌单要去设置里删）
export function deletePlaylist({ id } = {}) {
  const pid = String(id == null ? "" : id);
  if (pid.indexOf(ARTIST_PL) === 0) {
    const aid = pid.slice(ARTIST_PL.length);
    saveFollowed(loadFollowed().filter((a) => a.id !== aid));
    return;
  }
  if (pid.indexOf(IMPORT_PL) === 0) {
    // 设置里的那行保留（插件改不了设置），先把这条藏起来并清缓存；
    // 想再导入：到设置里把这一行删掉再保存一遍（或改个名字保存）即可
    impHide(pid);
    const cache = loadJSON(IMP_CACHE_KEY, {});
    if (cache && cache[pid]) {
      delete cache[pid];
      saveJSON(IMP_CACHE_KEY, cache);
      importSnapReset();
    }
    return;
  }
  throw fail("unavailable", "没有这个歌单");
}

// ===================== 导入歌单（网易云 / Spotify） =====================
// 设置项 importPlaylists：粘贴歌单链接（空格或换行分隔，可写「名字|链接」）。
// 网易云：曲目映射成 myhkw:wy:<网易云 id>，走已有的聚合站取流（能播能下）。
// Spotify：embed 页拿曲目表，逐首搜 YouTube Music 取第一条（结果缓存，第一次打开慢，之后秒开）。
const IMPORT_PL = "import:";
const IMPORT_SETTING = "importPlaylists";
const IMP_CACHE_KEY = "impCache"; // pid → { metaAt, at, name, imageUrl, count, tracks }
const IMP_TTL = 12 * 3600 * 1000;
const NE_CAP = 5000; // 网易云歌单上限（Finn 的点赞歌单 3100+ 首）

function loadJSON(key, def) {
  try {
    const v = host.storage.get(key);
    return v == null ? def : v;
  } catch (e) {
    return def;
  }
}

function saveJSON(key, v) {
  try {
    host.storage.set(key, v);
  } catch (e) {}
}

function remember(tr) {
  if (!tr || !tr.id) return;
  KNOWN.set(tr.id, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
}

function parseImportRef(s) {
  const str = String(s || "").trim();
  let m = str.match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/|spotify:playlist:)([A-Za-z0-9]+)/);
  if (m) return { kind: "spotify", sid: m[1] };
  m = str.match(/music\.163\.com\/(?:#\/)?(?:m\/)?playlist[^\s]*?[?&]id=(\d+)/);
  if (m) return { kind: "netease", sid: m[1] };
  if (/^\d{5,}$/.test(str)) return { kind: "netease", sid: str };
  m = str.match(/^netease:(\d+)$/);
  if (m) return { kind: "netease", sid: m[1] };
  return null;
}

// 被用户在侧栏删掉的导入歌单：设置里那行还在，但先藏起来（再点保存设置就恢复）
const IMP_HIDDEN_KEY = "impHidden";
const IMP_PREV_KEY = "impLastSetting";

function impHidden() {
  const h = loadJSON(IMP_HIDDEN_KEY, []);
  return Array.isArray(h) ? h : [];
}

function impHide(pid) {
  const h = impHidden();
  if (h.indexOf(pid) < 0) {
    h.push(pid);
    saveJSON(IMP_HIDDEN_KEY, h);
  }
}

function impUnhide(pid) {
  const h = impHidden();
  const i = h.indexOf(pid);
  if (i >= 0) {
    h.splice(i, 1);
    saveJSON(IMP_HIDDEN_KEY, h);
  }
}

function parseImportRefs(raw) {
  const out = [];
  const seen = {};
  for (const line of String(raw || "").split(/\r?\n/)) {
    for (const tok of line.split(/\s+/)) {
      let s = tok.trim();
      if (!s || s.charAt(0) === "#") continue;
      let title = "";
      const bar = s.indexOf("|");
      if (bar > 0) {
        title = s.slice(0, bar).trim();
        s = s.slice(bar + 1).trim();
      }
      const ref = parseImportRef(s);
      if (!ref) continue;
      const pid = IMPORT_PL + ref.kind + ":" + ref.sid;
      if (seen[pid]) continue;
      seen[pid] = 1;
      out.push({ pid: pid, kind: ref.kind, sid: ref.sid, title: title });
    }
  }
  return out;
}

function importRefs() {
  let raw = "";
  try {
    raw = String(host.setting(IMPORT_SETTING) || "");
  } catch (e) {}
  const hidden = impHidden();
  return parseImportRefs(raw).filter((r) => hidden.indexOf(r.pid) < 0);
}

// 设置变了（app 调 setSetting）：新增/改名的那行 → 取消隐藏 + 清缓存重新拉
export function setSetting({ key, value } = {}) {
  if (key !== IMPORT_SETTING) return;
  let prev = "";
  try {
    prev = String(loadJSON(IMP_PREV_KEY, "") || "");
  } catch (e) {}
  saveJSON(IMP_PREV_KEY, String(value == null ? "" : value));
  const oldRefs = parseImportRefs(prev);
  const newRefs = parseImportRefs(value);
  const cache = loadJSON(IMP_CACHE_KEY, {});
  let dirty = false;
  for (const r of newRefs) {
    const before = oldRefs.find((o) => o.pid === r.pid);
    if (!before || before.title !== r.title) {
      impUnhide(r.pid);
      if (cache && cache[r.pid]) {
        delete cache[r.pid];
        dirty = true;
      }
    }
  }
  if (dirty) {
    saveJSON(IMP_CACHE_KEY, cache);
    importSnapReset();
  }
}

// 网易云 cookie（可选设置 neCookie）：私有歌单（比如自己的「我喜欢的音乐」）不带 cookie 拉不到
function neCookie() {
  try {
    return String(host.setting("neCookie") || "").trim();
  } catch (e) {
    return "";
  }
}

async function impFetch(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 12000);
  try {
    const o = opts || {};
    const headers = Object.assign({ "user-agent": UA }, o.headers || {});
    return await fetch(url, Object.assign({}, o, { headers: headers, signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

// 导入歌单里的曲目快照（findRaw / getPlayable 兜底要用）——缓存成 id → track 的索引
let IMP_SNAP_INDEX = null;

function importSnapReset() {
  IMP_SNAP_INDEX = null;
}

function importSnap(id) {
  if (!IMP_SNAP_INDEX) {
    IMP_SNAP_INDEX = new Map();
    const cache = loadJSON(IMP_CACHE_KEY, {});
    for (const k of Object.keys(cache || {})) {
      const trs = (cache[k] && cache[k].tracks) || [];
      for (const t of trs) if (t && t.id) IMP_SNAP_INDEX.set(String(t.id), t);
    }
  }
  return IMP_SNAP_INDEX.get(String(id)) || null;
}

function neSongTrack(so) {
  const nid = String((so && so.id) || "");
  if (!nid) return null;
  const id = "myhkw:wy:" + nid;
  const ars = (Array.isArray(so.ar) ? so.ar : [])
    .map((a) => ({
      id: a && a.id ? "wy:ar:" + a.id : "",
      name: String((a && a.name) || ""),
      imageUrl: "",
    }))
    .filter((a) => a.name);
  const al = so.al || {};
  const tr = {
    id: id,
    name: String(so.name || ""),
    artists: ars.length ? ars : [{ id: "", name: "", imageUrl: "" }],
    album: {
      id: al.id ? "wy:al:" + al.id : "",
      name: String(al.name || ""),
      imageUrl: String(al.picUrl || ""),
      year: (() => {
        const pt = Number(so.publishTime) || 0;
        if (!pt) return 0;
        try {
          return new Date(pt).getFullYear() || 0;
        } catch (e) {
          return 0;
        }
      })(),
    },
    duration: Number(so.dt) || 0,
    url: "",
    unavailable: false,
  };
  if (!tr.name) return null;
  remember(tr);
  return tr;
}

// 网易云歌手/专辑 id 用前缀区分（YTM 是 UC… / MPREb_…）
function neArNum(id) {
  const m = /^wy:ar:(\d+)$/.exec(String(id || ""));
  return m ? m[1] : "";
}

function neAlNum(id) {
  const m = /^wy:al:(\d+)$/.exec(String(id || ""));
  return m ? m[1] : "";
}

async function neJson(url) {
  const h = { referer: "https://music.163.com/" };
  const ck = neCookie();
  if (ck) h.cookie = ck;
  const res = await impFetch(url, { headers: h }, 15000);
  if (!res.ok) throw fail("unavailable", "网易云接口 " + res.status);
  return res.json();
}

async function neArtistPage(id) {
  const nid = neArNum(id);
  const [info, albs] = await Promise.all([
    neJson("https://music.163.com/api/v1/artist/" + nid),
    neJson("https://music.163.com/api/artist/albums/" + nid + "?limit=100&offset=0").catch(() => null),
  ]);
  const a = (info && info.artist) || {};
  const me = { id: "wy:ar:" + nid, name: String(a.name || id), imageUrl: String(a.picUrl || "") };
  me.following = loadFollowed().some((x) => x.id === me.id);
  if (me.name) ARTIST_INFO.set(me.id, { id: me.id, name: me.name, imageUrl: me.imageUrl });
  const tracks = [];
  for (const so of (info && info.hotSongs) || []) {
    const t = neSongTrack(so);
    if (t) tracks.push(t);
  }
  const albums = [];
  const seen = new Set();
  for (const x of (albs && albs.hotAlbums) || []) {
    const aid = "wy:al:" + x.id;
    if (seen.has(aid)) continue;
    seen.add(aid);
    albums.push({
      id: aid,
      name: String(x.name || ""),
      imageUrl: String(x.picUrl || ""),
      artists: [me],
      released: x.publishTime ? String(new Date(x.publishTime).getFullYear()) : "",
    });
  }
  return { artist: me, tracks, albums: ytmSortAlbums(albums) };
}

async function neAlbumPage(id) {
  const nid = neAlNum(id);
  const j = await neJson("https://music.163.com/api/v1/album/" + nid);
  const x = (j && j.album) || {};
  const year = x.publishTime ? new Date(x.publishTime).getFullYear() || 0 : 0;
  const src = Array.isArray(x.artists) && x.artists.length ? x.artists : x.artist ? [x.artist] : [];
  const artists = src
    .filter(Boolean)
    .map((a) => ({ id: a.id ? "wy:ar:" + a.id : "", name: String(a.name || ""), imageUrl: "" }))
    .filter((a) => a.name);
  const al = {
    id: "wy:al:" + nid,
    name: String(x.name || id),
    imageUrl: String(x.picUrl || ""),
    artists,
    released: year ? String(year) : "",
  };
  const tracks = [];
  for (const so of (j && j.songs) || []) {
    const t = neSongTrack(so);
    if (!t) continue;
    if (!t.album.year && year) t.album.year = year;
    tracks.push(t);
  }
  return { album: al, tracks };
}

async function neDetail(id, n) {
  const h = { referer: "https://music.163.com/" };
  const ck = neCookie();
  if (ck) h.cookie = ck;
  const res = await impFetch(
    "https://music.163.com/api/v6/playlist/detail?id=" + encodeURIComponent(id) + "&n=" + (n || 1000),
    { headers: h }
  );
  if (!res.ok) throw new Error("netease " + res.status);
  const j = await res.json();
  const pl = (j && j.playlist) || null;
  if (!pl || !pl.name) {
    const code = j && j.code != null ? " (code " + j.code + ")" : "";
    throw new Error("网易云歌单拉不到" + code + "：可能是不存在，或者是私有歌单（在插件设置 neCookie 里填你网页版的 Cookie）");
  }
  return pl;
}

// 网易云歌曲详情：200 一批、4 路并发（4000 首 ≈ 2.5s）
async function neSongs(ids) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  const out = [];
  const one = async (chunk) => {
    try {
      const hd = { "content-type": "application/x-www-form-urlencoded", referer: "https://music.163.com/" };
      const ck2 = neCookie();
      if (ck2) hd.cookie = ck2;
      const res = await impFetch(
        "https://music.163.com/api/v3/song/detail",
        {
          method: "POST",
          headers: hd,
          body: "c=" + encodeURIComponent(JSON.stringify(chunk.map((x) => ({ id: Number(x) })))),
        },
        15000
      );
      if (!res.ok) return [];
      const j = await res.json();
      return (j && j.songs) || [];
    } catch (e) {
      return [];
    }
  };
  for (let i = 0; i < chunks.length; i += 4) {
    const part = await Promise.all(chunks.slice(i, i + 4).map(one));
    for (const list of part) for (const so of list) out.push(so);
  }
  return out;
}

async function neResolve(pl) {
  const order = [];
  const seen = new Set();
  const got = {};
  for (const x of pl.trackIds || []) {
    const id = String((x && x.id) || "");
    if (id && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const s of pl.tracks || []) {
    const id = String((s && s.id) || "");
    if (!id) continue;
    got[id] = s;
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  const wanted = order.slice(0, NE_CAP);
  const missing = wanted.filter((id) => !got[id]);
  if (missing.length) {
    for (const so of await neSongs(missing)) got[String(so.id)] = so;
  }
  const tracks = [];
  for (const id of wanted) {
    const t = got[id] ? neSongTrack(got[id]) : null;
    if (t) tracks.push(t);
  }
  return tracks;
}

function spArtistNames(s) {
  return String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

async function spEmbed(sid) {
  const res = await impFetch("https://open.spotify.com/embed/playlist/" + encodeURIComponent(sid), {
    headers: { accept: "text/html" },
  });
  if (!res.ok) throw new Error("spotify " + res.status);
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("spotify: 页面里没有曲目数据");
  const j = JSON.parse(m[1]);
  const pp = (j && j.props && j.props.pageProps) || {};
  const data = (pp.state && pp.state.data) || {};
  const ent = data.entity || {};
  const items = [];
  for (const t of ent.trackList || []) {
    const title = String((t && t.title) || "").trim();
    if (!title) continue;
    const uri = String(t.uri || "");
    const tid = uri.split(":").pop() || String(t.uid || "");
    items.push({ tid: tid, title: title, artists: spArtistNames(t.subtitle), duration: Number(t.duration) || 0 });
  }
  let imageUrl = "";
  const srcs = (ent.coverArt && ent.coverArt.sources) || [];
  if (srcs.length && srcs[0] && srcs[0].url) imageUrl = String(srcs[0].url);
  return { name: String(ent.name || ""), imageUrl: imageUrl, items: items };
}

// Spotify 曲目 → 列表里先按原样显示（id = sp:<spotify trackId>），播放/下载时才去 YouTube Music 搜一条并记住 vid。
// 不做批量预搜：连续 50+ 次搜索会被 YouTube 判成机器人，把出口 IP 拉黑（403 "Sorry..." 页）。
function spCache() {
  const m = loadJSON("spMap", {});
  return m && typeof m === "object" ? m : {};
}

function spVid(key) {
  const h = spCache()[key];
  return (h && h.vid) || "";
}

function spSetVid(key, vid) {
  const m = spCache();
  m[key] = { at: Date.now(), vid: vid };
  saveJSON("spMap", m);
}

function spPlaceholder(it) {
  const id = "sp:" + it.tid;
  const ars = (it.artists || []).map((n) => ({ id: "", name: n, imageUrl: "" }));
  const tr = {
    id: id,
    name: it.title,
    artists: ars.length ? ars : [{ id: "", name: "", imageUrl: "" }],
    album: { id: "", name: "", imageUrl: "" },
    duration: Number(it.duration) || 0,
    url: "",
    unavailable: false,
  };
  remember(tr);
  return tr;
}

// 播放 sp: 曲目时现搜一条 YouTube Music（1 次搜索），命中就缓存 videoId
async function spResolveVid(key, tr) {
  const old = spVid(key);
  if (old) return old;
  const nm = tr && tr.name ? (tr.name + " " + ((tr.artists && tr.artists[0] && tr.artists[0].name) || "")).trim() : "";
  if (!nm) return "";
  let hit = null;
  try {
    hit = await ytmTopTrack(nm);
  } catch (e) {}
  const vid = hit ? ytVideoId(hit.id) : "";
  if (vid) spSetVid(key, vid);
  return vid;
}

function impCache() {
  const c = loadJSON(IMP_CACHE_KEY, {});
  return c && typeof c === "object" ? c : {};
}

async function importMeta(ref) {
  const cache = impCache();
  const hit = cache[ref.pid] || {};
  if (hit.metaAt && Date.now() - hit.metaAt < IMP_TTL) return hit;
  const meta = Object.assign({}, hit);
  try {
    if (ref.kind === "netease") {
      const pl = await neDetail(ref.sid, 1);
      meta.name = ref.title || String(pl.name || ref.sid);
      meta.imageUrl = String(pl.coverImgUrl || "");
      meta.count = Number(pl.trackCount) || (pl.trackIds || []).length;
    } else {
      const sp = await spEmbed(ref.sid);
      meta.name = ref.title || sp.name || ref.sid;
      meta.imageUrl = sp.imageUrl || "";
      meta.count = sp.items.length;
    }
  } catch (e) {
    dbg("导入歌单信息失败 " + ref.pid + ": " + ((e && e.message) || e));
  }
  meta.metaAt = Date.now();
  cache[ref.pid] = meta;
  saveJSON(IMP_CACHE_KEY, cache);
  importSnapReset();
  return meta;
}

// 打开导入歌单时：缓存超过 1 分钟就先给旧的，同时后台重拉一遍（下次点开就是新的）
const impBusy = {};

function impRefreshSoon(ref) {
  const t = impBusy[ref.pid] || 0;
  if (Date.now() - t < 60000) return;
  impBusy[ref.pid] = Date.now();
  Promise.resolve()
    .then(() => importPlaylist(ref.pid, true))
    .catch(() => {})
    .then(() => {
      impBusy[ref.pid] = 0;
    });
}

async function importPlaylist(pid, force) {
  const ref = importRefs().find((r) => r.pid === pid);
  if (!ref) throw fail("unavailable", "设置里已经没有这个歌单了（importPlaylists）");
  const cache = impCache();
  const hit = cache[pid];
  if (!force && hit && hit.at && Array.isArray(hit.tracks) && hit.tracks.length && Date.now() - hit.at < IMP_TTL) {
    for (const t of hit.tracks) remember(t);
    if (Date.now() - hit.at > 60000) impRefreshSoon(ref);
    return {
      id: pid,
      name: hit.name || ref.sid,
      imageUrl: hit.imageUrl || "",
      mine: true,
      trackCount: hit.tracks.length,
      tracks: hit.tracks,
    };
  }
  let name = (hit && hit.name) || ref.title || ref.sid;
  let imageUrl = (hit && hit.imageUrl) || "";
  let count = (hit && hit.count) || 0;
  let tracks = [];
  try {
    if (ref.kind === "netease") {
      const pl = await neDetail(ref.sid, 1000);
      name = ref.title || String(pl.name || name);
      imageUrl = String(pl.coverImgUrl || imageUrl);
      count = Number(pl.trackCount) || count;
      tracks = await neResolve(pl);
    } else {
      const sp = await spEmbed(ref.sid);
      name = ref.title || sp.name || name;
      imageUrl = sp.imageUrl || imageUrl;
      count = sp.items.length || count;
      tracks = [];
      for (const it of sp.items) tracks.push(spPlaceholder(it));
    }
  } catch (e) {
    if (force) throw e; // 后台刷新失败：保留旧缓存，别动它
    if (hit && Array.isArray(hit.tracks) && hit.tracks.length) {
      for (const t of hit.tracks) remember(t);
      return { id: pid, name: hit.name || name, imageUrl: hit.imageUrl || imageUrl, mine: true, trackCount: hit.tracks.length, tracks: hit.tracks };
    }
    throw fail("unavailable", "导入歌单拉不下来：" + ((e && e.message) || e));
  }
  // Spotify 没匹配完（超时）：at 记 0，下次打开接着匹配（已查过的在 spMap 里）
  tracks = uniqueBySong(tracks);
  cache[pid] = { metaAt: Date.now(), at: Date.now(), name: name, imageUrl: imageUrl, count: count, tracks: tracks };
  saveJSON(IMP_CACHE_KEY, cache);
  importSnapReset();
  return { id: pid, name: name, imageUrl: imageUrl, mine: true, trackCount: tracks.length, tracks: tracks };
}

export async function like({ id, on } = {}) {
  const key = String(id == null ? "" : id);
  if (!key) return;
  const all = loadLiked();
  const i = all.findIndex((r) => r.id === key);
  const tr = KNOWN.get(key) || importSnap(key) || null;
  if (!on) {
    // 取消赞 = 把「同一首歌」的记录都删掉（哪怕当初是另一个平台那条）
    const keep = all.filter((r) => r.id !== key && !(tr && r.track && sameSong(r.track, tr)));
    if (keep.length !== all.length) saveLiked(keep);
    return; // 本地/远端文件保留，不删
  }
  if (i >= 0) {
    if (all[i].status !== "downloaded") queueDownload(all[i]);
    return;
  }
  if (!tr) throw fail("unavailable", "找不到这首歌的资料，请重新搜索后再点红心");
  // 同一首歌（换个平台/来源）已经点过赞 → 不再重复入库，共用那一条
  const same = all.find((r) => r.track && sameSong(r.track, tr));
  if (same) {
    if (same.status !== "downloaded") queueDownload(same);
    return;
  }
  const rec = { id: key, track: tr, addedAt: Date.now(), status: "pending" };
  const fresh = loadLiked();
  if (!fresh.some((r) => r.id === key)) {
    fresh.unshift(rec);
    saveLiked(fresh);
  }
  queueDownload(rec);
}

function patchRecord(id, patch) {
  const all = loadLiked();
  const rec = all.find((r) => r.id === id);
  if (!rec) return null;
  Object.assign(rec, patch);
  saveLiked(all);
  return rec;
}

// 文件布局（主流本地音乐库约定：按标签分艺人/专辑目录，文件名用歌名）：
//   <根>/<艺人>/<专辑>/<歌名>.<ext>
// 路径段做文件系统清洗（去掉 \ / : * ? " < > | 和控制字符，限长）。
function sanitizeSeg(x, maxLen) {
  let s = String(x == null ? "" : x)
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  if (!s) s = "Unknown";
  if (s.length > maxLen) s = s.slice(0, maxLen).trim();
  return s;
}

function relPathFor(track, ext) {
  const tr = track || {};
  const ar = (tr.artists && tr.artists[0] && tr.artists[0].name) || "";
  const al = (tr.album && tr.album.name) || "";
  const nm = tr.name || "";
  return (
    sanitizeSeg(ar || "Unknown Artist", 60) +
    "/" +
    sanitizeSeg(al || "Unknown Album", 80) +
    "/" +
    sanitizeSeg(nm || "Unknown Title", 90) +
    "." +
    String(ext || "mp3").toLowerCase()
  );
}

function urlForRemote(base, rel) {
  const parts = String(rel || "").split("/").map(encodeURIComponent);
  return base.replace(/\/+$/, "") + "/" + parts.join("/");
}

function downloadDir() {
  let d = "";
  try {
    d = String(host.setting("downloadDir") || "").trim();
  } catch (e) {}
  if (!d) d = String(host.dataDir || host.dir || ".") + "/downloads";
  return d.replace(/[\\/]+$/, "");
}

function localFileFor(id, type) {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, "_");
  return downloadDir() + "/" + safe + "." + String(type || "mp3").toLowerCase();
}

const dlQueue = [];
let dlRunning = 0;

function queueDownload(rec) {
  if (!rec || rec.status === "downloaded") return;
  if (dlQueue.some((q) => q.id === rec.id)) return;
  dlQueue.push({ id: rec.id, track: rec.track });
  pump();
}

function pump() {
  while (dlRunning < DL_CONCURRENCY && dlQueue.length > 0) {
    const job = dlQueue.shift();
    dlRunning++;
    downloadJob(job)
      .catch((e) => patchRecord(job.id, { status: "failed", error: String((e && e.message) || e) }))
      .then(() => {
        dlRunning--;
        pump();
      });
  }
}

// 远程保险库（音乐存 PC，不占 Mac 磁盘）：
//   sshHost 非空 → 下载走 ssh 在远端 curl，播放用 remoteURL 的 http 地址
//   sshHost 留空 → 下载到本机 downloadDir，播放用 file://
function remoteConfig() {
  let hostName = "";
  let dir = "";
  let base = "";
  try {
    hostName = String(host.setting("sshHost") || "").trim();
    dir = String(host.setting("remoteDir") || "").trim() || "/data/music";
    base = String(host.setting("remoteURL") || "").trim().replace(/\/+$/, "");
  } catch (e) {}
  if (!hostName) return null;
  return { hostName: hostName, dir: dir, base: base };
}

function fileNameFor(id, type) {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, "_");
  return safe + "." + String(type || "mp3").toLowerCase();
}

async function downloadJob(job) {
  patchRecord(job.id, { status: "downloading", error: "" });
  const vid = ytVideoId(job.id);
  if (vid) {
    await downloadYtJob(job, vid);
    return;
  }
  let st;
  try {
    st = await getPlayable(job.id);
  } catch (e) {
    patchRecord(job.id, { status: "failed", error: "取流失败: " + String((e && e.message) || e) });
    return;
  }
  const type = String(st.type || "mp3").toLowerCase();
  const name = relPathFor(job.track, type);
  const referer = (st.headers && (st.headers.Referer || st.headers.referer)) || "";
  const agent = (st.headers && (st.headers["User-Agent"] || st.headers["user-agent"])) || UA;
  const remote = remoteConfig();
  let proc;
  try {
    if (remote) {
      proc = host.spawn("bin/fetch-remote.sh", [remote.hostName, remote.dir, name, st.url, referer, agent]);
    } else {
      proc = host.spawn("bin/fetch.sh", [downloadDir() + "/" + name, st.url, referer, agent]);
    }
  } catch (e) {
    patchRecord(job.id, { status: "failed", error: "启动下载失败: " + String((e && e.message) || e) });
    return;
  }
  for (;;) {
    const line = await proc.readLine();
    if (line === null || line === undefined) break;
    console.log("fetch:", line);
  }
  const code = await proc.wait();
  if (code === 0) {
    if (remote) {
      patchRecord(job.id, { status: "downloaded", via: "remote", remote: name, file: "", type, quality: st.quality || "" });
    } else {
      patchRecord(job.id, { status: "downloaded", via: "local", file: downloadDir() + "/" + name, type, quality: st.quality || "" });
    }
  } else {
    let why = "";
    try {
      why = String((await proc.errorOutput()) || "");
    } catch (e) {}
    patchRecord(job.id, { status: "failed", error: "下载失败" + (why ? ": " + why.slice(0, 200) : "") });
  }
}

// YouTube 曲目：yt-dlp 转 mp3 → 本机 downloadDir 或 ssh 送到远端保险库
async function downloadYtJob(job, videoId) {
  const tools = await ytTools();
  if (!tools.ytdlp) {
    patchRecord(job.id, { status: "failed", error: "没找到 yt-dlp" });
    return;
  }
  const name = relPathFor(job.track, "mp3");
  const remote = remoteConfig();
  const ck = ytCookies();
  let proc;
  try {
    if (remote) {
      proc = host.spawn("bin/fetch-yt-remote.sh", [remote.hostName, remote.dir, name, videoId, ck, tools.ytdlp, tools.node, tools.ffmpeg]);
    } else {
      proc = host.spawn("bin/fetch-yt.sh", [downloadDir() + "/" + name, videoId, ck, tools.ytdlp, tools.node, tools.ffmpeg]);
    }
  } catch (e) {
    patchRecord(job.id, { status: "failed", error: "启动下载失败: " + String((e && e.message) || e) });
    return;
  }
  for (;;) {
    const line = await proc.readLine();
    if (line === null || line === undefined) break;
    console.log("fetch-yt:", line);
  }
  const code = await proc.wait();
  if (code === 0) {
    if (remote) {
      patchRecord(job.id, { status: "downloaded", via: "remote", remote: name, file: "", type: "mp3", quality: "high" });
    } else {
      patchRecord(job.id, { status: "downloaded", via: "local", file: downloadDir() + "/" + name, type: "mp3", quality: "high" });
    }
  } else {
    let why = "";
    try {
      why = String((await proc.errorOutput()) || "");
    } catch (e) {}
    patchRecord(job.id, { status: "failed", error: "下载失败" + (why ? ": " + why.slice(0, 200) : "") });
  }
}

// 播放：收藏过且已下好 → 播保险库里的那一份；否则走在线源。
export async function stream({ id, quality }) {
  try {
    return await streamPick({ id, quality });
  } catch (e) {
    dbg("stream " + id + " failed: " + ((e && e.message) || e));
    throw e;
  }
}

async function streamPick({ id, quality }) {
  const rec = likedRecordFor(id) || null;
  if (rec && rec.status === "downloaded") {
    if (rec.via === "remote" && rec.remote) {
      const rc = remoteConfig();
      if (rc && rc.base) {
        return { url: urlForRemote(rc.base, rec.remote), type: rec.type || "mp3", quality: rec.quality || "standard" };
      }
    }
    if (rec.file) {
      return { url: "file://" + rec.file, type: rec.type || "mp3", quality: rec.quality || "standard" };
    }
  }
  return getPlayable(id);
}

// 插件加载时：上次没下完 / 下失败的收藏，接着再试一次。
try {
  for (const r of loadLiked()) {
    if (r && r.status !== "downloaded") queueDownload(r);
  }
} catch (e) {}

try {
  dbg("boot v0.9.5 fetch=" + typeof fetch + " host.spawn=" + typeof host.spawn);
} catch (e) {}
