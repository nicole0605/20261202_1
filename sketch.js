import * as THREE from "three"; // 匯入 three.js 0.160.0 作為 3D 繪圖引擎
const SERVER_URL = 'https://cfchen58.synology.me:3443'; // 指定老師的全班共用多人伺服器
const MP = window.MP || null; // 取得 index.html 載入的老師多人連線工具
const lookColors = [0xe87557, 0x4d9b91, 0x637fc2, 0xf3bd45, 0xad79be, 0x58a887]; // 依角色編號提供遠端角色上衣色彩

const mount = document.querySelector("#app"); // 取得場景與介面的共同容器
const islands = [ // 整理六座浮島的水平位置
  { x: -12, z: 0 }, // 設定第一座浮島的位置
  { x: -6, z: 0 }, // 設定第二座浮島的位置
  { x: 0, z: 0 }, // 設定中央浮島的位置
  { x: 6, z: 0 }, // 設定第四座浮島的位置
  { x: 12, z: 0 }, // 設定第五座浮島的位置
  { x: -6, z: -7.5 } // 將第六座市場平台放在交通區旁側
]; // 結束浮島位置設定
const colors = { water: 0x9bd6dc, nightWater: 0x425f78, sand: 0xf2e5c7, wood: 0x9c7049, yellow: 0xf4c842, grass: 0x88b97b }; // 集中管理場景色彩
let scene; // 保存 three.js 場景
let camera; // 保存正交攝影機
let renderer; // 保存 three.js 渲染器
let water; // 保存可微幅起伏的水面
let waterBaseHeights; // 保存水面初始頂點高度
let sunLight; // 保存會隨日夜切換的方向光
let nightMode = false; // 記錄目前是否為夜間模式
let orbitAngle = 0; // 記錄場景左右旋轉角度並從右上方俯視
let zoomLevel = 1; // 記錄攝影機縮放比例
let clock; // 保存場景動畫計時器
const walkers = []; // 保存需要逐影格行走動畫的角色
const surfaceMeshes = []; // 保存可由滑鼠 Raycaster 點選的地面網格
const bridgePaths = []; // 保存所有相連平台之間的橋面導航資料
const blockers = []; // 保存樹木與建築的角色碰撞範圍
const stamps = []; // 保存六個答題集章地點與蓋章狀態
const remotePlayers = new Map(); // 依多人連線識別碼保存遠端角色模型
const remoteAvatarProfiles = new Map(); // 保存其他玩家透過多人訊息分享的外觀
const knownRemotePlayerIds = new Set(); // 記錄已同步外觀的玩家以避免重複傳送
const raycaster = new THREE.Raycaster(); // 建立滑鼠點擊地面的射線檢測器
const pressedKeys = new Set(); // 保存目前按住的方向鍵供 p5 主迴圈讀取
let player; // 保存可由方向鍵或滑鼠控制的主角
let playerRoute = []; // 保存主角自動導航的分段路徑
let playerRouteIndex = 0; // 記錄目前正在前往的導航節點
let playerWalkTime = 0; // 記錄主角走路擺動的動畫時間
let cameraTarget; // 保存平滑跟隨攝影機的注視位置
let playerName = "小旅人"; // 保存玩家自訂的角色姓名
let sceneStarted = false; // 記錄玩家是否已完成進入遊戲前的角色設定
let currentDescription = "走進橘色集章圈，答對六道數學題收集旅行印章。"; // 保存集章介面目前顯示的地點說明
let completed = false; // 記錄是否已收齊所有地點印章
let firstTryCorrectCount = 0; // 記錄第一次就答對的題數
let activeQuizStamp = null; // 保存目前正在作答的集章地點
let quizPanel; // 保存數學選擇題介面
let answerFeedback = ""; // 保存最近一次作答的圖示
let answerFeedbackUntil = 0; // 保存作答圖示的顯示期限
let playerLook = 0; // 保存傳給共用伺服器的角色編號
let multiplayerPanel; // 保存多人連線與聊天室面板
let multiplayerStatus; // 保存多人連線狀態文字
let multiplayerPlayers; // 保存同房間玩家清單
let multiplayerChatLog; // 保存多人聊天室訊息
let multiplayerChatInput; // 保存多人聊天室輸入欄位
let localAvatarProfile = null; // 保存本機玩家選擇的外觀供其他玩家顯示
const playerRadius = 0.17; // 設定主角與樹木及建築之間的碰撞半徑

function material(color, roughness = 0.78) { // 建立具有柔和反光的標準材質
  return new THREE.MeshStandardMaterial({ color, roughness }); // 回傳共用材質實例
} // 結束材質建立函式

function makeBox(parent, size, position, color, options = {}) { // 建立並放置方塊造型物件
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), options.material || material(color)); // 建立方塊網格與材質
  mesh.position.set(...position); // 設定物件所在位置
  mesh.castShadow = options.castShadow !== false; // 預設讓物件投射柔和陰影
  mesh.receiveShadow = options.receiveShadow !== false; // 預設讓物件接收柔和陰影
  if (options.rotation) mesh.rotation.set(...options.rotation); // 有指定角度時設定物件旋轉
  parent.add(mesh); // 將方塊加入指定群組
  return mesh; // 回傳方塊供後續操作
} // 結束方塊建立函式

function addBoxBlocker(group, x, z, width, depth, padding = 0.12) { // 註冊建築或長椅的矩形碰撞範圍
  blockers.push({ x: group.position.x + x, z: group.position.z + z, halfX: width / 2 + padding, halfZ: depth / 2 + padding }); // 將平台區域座標換算成世界座標
} // 結束矩形碰撞註冊函式

function addCircleBlocker(group, x, z, radius) { // 註冊樹木或路燈的圓形碰撞範圍
  blockers.push({ x: group.position.x + x, z: group.position.z + z, radius }); // 將平台區域座標換算成世界座標
} // 結束圓形碰撞註冊函式

function registerWalkSurface(mesh, data) { // 註記 Raycaster 可選取的平台或橋面
  Object.assign(mesh.userData, data); // 將平台編號或橋樑編號附加至地面網格
  surfaceMeshes.push(mesh); // 加入滑鼠點地時使用的地面網格清單
} // 結束可行走地面註冊函式

function makeInstancedBoxes(parent, size, positions, color) { // 以 InstancedMesh 高效率繪製重複方塊
  if (positions.length === 0) return null; // 沒有方塊時不建立空的實例網格
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(...size), material(color), positions.length); // 共用幾何與材質繪製大量方塊
  const transform = new THREE.Object3D(); // 建立暫存物件以計算各實例矩陣
  positions.forEach((position, index) => { // 逐一設定實例的位置與角度
    transform.position.set(position[0], position[1], position[2]); // 設定實例的局部座標
    transform.rotation.set(position[3] || 0, position[4] || 0, position[5] || 0); // 設定實例的斜紋或立面角度
    transform.updateMatrix(); // 更新此實例的轉換矩陣
    mesh.setMatrixAt(index, transform.matrix); // 寫入實例矩陣資料
  }); // 結束重複方塊的矩陣設定
  mesh.castShadow = false; // 避免裝飾方塊增加陰影繪製負擔
  mesh.receiveShadow = false; // 避免裝飾方塊增加陰影接收負擔
  parent.add(mesh); // 將高效率實例網格加入場景群組
  return mesh; // 回傳實例網格供後續調整
} // 結束實例方塊建立函式

function makeCylinder(parent, radiusTop, radiusBottom, height, position, color, radialSegments = 8) { // 建立低多邊形圓柱
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments), material(color)); // 建立圓柱網格
  mesh.position.set(...position); // 設定圓柱所在位置
  mesh.castShadow = true; // 讓圓柱投射柔和陰影
  mesh.receiveShadow = true; // 讓圓柱接收柔和陰影
  parent.add(mesh); // 將圓柱加入指定群組
  return mesh; // 回傳圓柱供後續操作
} // 結束圓柱建立函式

function makeSphere(parent, radius, position, color, detail = 1) { // 建立低多邊形球體
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, detail), material(color)); // 使用正二十面體呈現低多邊形表面
  mesh.position.set(...position); // 設定球體所在位置
  mesh.castShadow = true; // 讓球體投射柔和陰影
  mesh.receiveShadow = true; // 讓球體接收柔和陰影
  parent.add(mesh); // 將球體加入指定群組
  return mesh; // 回傳球體供後續操作
} // 結束球體建立函式

function makeChibi(parameters = {}) { // 依照外觀參數製作低多邊形行人
  const shirtColor = parameters.shirtColor === undefined ? 0x4d9b91 : parameters.shirtColor; // 讀取上衣顏色或使用預設青綠色
  const hairColor = parameters.hairColor === undefined ? 0x49372f : parameters.hairColor; // 讀取頭髮顏色或使用預設深棕色
  const skinColor = parameters.skinColor === undefined ? 0xf0c7a6 : parameters.skinColor; // 讀取膚色或使用預設暖膚色
  const pantsColor = parameters.pantsColor === undefined ? 0x435b71 : parameters.pantsColor; // 讀取褲子顏色或使用預設藍灰色
  const character = new THREE.Group(); // 建立角色整體旋轉與移動群組
  const position = parameters.position || [0, 0.68, 0]; // 讀取角色在平台上的起始位置
  character.position.set(position[0], position[1], position[2]); // 放置角色並讓腳底貼近平台
  character.scale.setScalar(parameters.scale === undefined ? 0.82 : parameters.scale); // 設定角色大小
  character.userData.name = parameters.name || ""; // 保存角色姓名供介面顯示使用
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.19, 4, 8), material(shirtColor)); // 以膠囊形製作與頭部比例相稱的上衣身體
  body.userData.avatarPart = "shirt"; // 標記上衣部位以同步遠端玩家外觀
  body.position.y = 0.63; // 將身體放在骨盆與頭部之間
  body.castShadow = true; // 讓身體投射陰影
  character.add(body); // 將身體加入角色群組
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), material(skinColor)); // 以球體製作圓潤頭部
  head.position.y = 1.08; // 將頭部放在身體上方
  head.castShadow = true; // 讓頭部投射陰影
  character.add(head); // 將頭部加入角色群組
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.187, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.62), material(hairColor)); // 以半球髮帽製作低多邊形頭髮
  hair.userData.avatarPart = "hair"; // 標記頭髮部位以同步遠端玩家外觀
  hair.position.y = 1.09; // 將頭髮覆蓋在頭頂與後腦
  hair.castShadow = true; // 讓頭髮投射陰影
  character.add(hair); // 將頭髮加入角色群組
  const eyeMaterial = material(0x26373a, 0.42); // 建立深色眼睛材質
  for (const eyeX of [-0.062, 0.062]) { // 在臉部兩側排列眼睛
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 5), eyeMaterial); // 建立簡潔的球形眼睛
    eye.position.set(eyeX, 1.09, 0.158); // 將眼睛朝向角色前方
    character.add(eye); // 將眼睛加入角色群組
  } // 結束眼睛排列
  const addCapsulePart = (parent, radius, length, color, y) => { // 建立指定半徑與長度的膠囊肢體
    const part = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 7), material(color)); // 建立低多邊形膠囊網格
    part.position.y = y; // 設定膠囊在關節內的位置
    part.castShadow = true; // 讓膠囊肢體投射陰影
    parent.add(part); // 將肢體接到指定關節群組
    return part; // 回傳膠囊供後續調整
  }; // 結束膠囊肢體建立函式
  const arms = []; // 保存左右肩關節以供擺臂動畫使用
  const legs = []; // 保存左右髖關節以供擺腿動畫使用
  for (const side of [-1, 1]) { // 建立左右兩側手臂與雙腿
    const armJoint = new THREE.Group(); // 建立可旋轉的肩關節群組
    armJoint.position.set(side * 0.235, 0.79, 0); // 將肩關節接在身體兩側
    const upperArm = addCapsulePart(armJoint, 0.055, 0.2, shirtColor, -0.13); // 以膠囊形連接上臂
    upperArm.userData.avatarPart = "shirt"; // 標記上臂部位以同步遠端玩家外觀
    addCapsulePart(armJoint, 0.044, 0.09, skinColor, -0.34); // 以膠囊形連接手掌
    character.add(armJoint); // 將手臂關節接入角色骨架
    arms.push(armJoint); // 記錄肩關節供走路動畫使用
    const legJoint = new THREE.Group(); // 建立可旋轉的髖關節群組
    legJoint.position.set(side * 0.105, 0.42, 0); // 將髖關節接在身體下方
    const pants = addCapsulePart(legJoint, 0.068, 0.2, pantsColor, -0.145); // 以膠囊形連接腿部
    pants.userData.avatarPart = "pants"; // 標記褲子部位以同步遠端玩家外觀
    const foot = addCapsulePart(legJoint, 0.055, 0.1, 0x46525a, -0.34); // 以膠囊形製作鞋子
    foot.rotation.z = Math.PI / 2; // 將鞋子的膠囊方向轉為水平
    character.add(legJoint); // 將髖關節接入角色骨架
    legs.push(legJoint); // 記錄髖關節供走路動畫使用
  } // 結束左右肢體建立
  if (parameters.backpack) { // 依照參數決定是否裝上背包
    makeBox(character, [0.27, 0.32, 0.14], [0, 0.65, -0.22], parameters.backpackColor || 0xc36d48); // 在角色背後加上小型背包
    for (const strapX of [-0.12, 0.12]) makeBox(character, [0.045, 0.35, 0.045], [strapX, 0.7, -0.11], 0x594a40); // 以窄帶連接背包肩帶
  } // 結束背包外觀設定
  if (parameters.helmet) { // 依照參數決定是否配戴安全帽
    const helmetColor = parameters.helmetColor || 0xf3bd45; // 讀取安全帽顏色或使用醒目黃色
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.21, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), material(helmetColor)); // 以半球製作安全帽帽殼
    helmet.position.y = 1.2; // 將安全帽帽殼放在頭頂
    helmet.castShadow = true; // 讓安全帽投射陰影
    character.add(helmet); // 將安全帽加入角色群組
    makeCylinder(character, 0.235, 0.235, 0.045, [0, 1.2, 0], helmetColor, 8); // 加上低矮帽簷
  } // 結束安全帽外觀設定
  character.userData.walk = { // 記錄骨架與行走路徑參數
    arms, // 保存手臂關節陣列
    legs, // 保存腿部關節陣列
    originX: position[0], // 保存巡走路徑中心的水平座標
    originY: position[1], // 保存角色腳底基準高度
    originZ: position[2], // 保存巡走路徑中心的縱深座標
    phase: parameters.phase || 0, // 設定角色步伐的起始相位
    radiusX: parameters.patrolRadiusX === undefined ? 0.55 : parameters.patrolRadiusX, // 設定巡走路徑的水平半徑
    radiusZ: parameters.patrolRadiusZ === undefined ? 0.45 : parameters.patrolRadiusZ, // 設定巡走路徑的縱深半徑
    speed: parameters.speed === undefined ? 2.4 : parameters.speed // 設定角色步伐速度
  }; // 結束行走參數記錄
  return character; // 回傳可放置與驅動動畫的角色群組
} // 結束 makeChibi 角色建立函式

function animateWalk(character, time) { // 讓角色手腳擺動並沿橢圓路徑前進
  const walk = character.userData.walk; // 讀取角色專屬的骨架與巡走參數
  if (!walk) return; // 遇到非角色群組時安全略過
  const cycle = time * walk.speed + walk.phase; // 計算角色目前的步伐相位
  const swing = Math.sin(cycle) * 0.48; // 用正弦波計算手腳前後擺動角度
  walk.arms[0].rotation.x = swing; // 讓左臂向前後擺動
  walk.arms[1].rotation.x = -swing; // 讓右臂與左臂反向擺動
  walk.legs[0].rotation.x = -swing; // 讓左腿與同側手臂反向擺動
  walk.legs[1].rotation.x = swing; // 讓右腿與同側手臂反向擺動
  const travel = cycle * 0.32; // 計算角色繞行路徑的前進角度
  const nextX = walk.originX + Math.cos(travel) * walk.radiusX; // 計算角色下一刻的水平位置
  const nextZ = walk.originZ + Math.sin(travel) * walk.radiusZ; // 計算角色下一刻的縱深位置
  const tangentX = -Math.sin(travel) * walk.radiusX; // 計算行走路徑的水平切線方向
  const tangentZ = Math.cos(travel) * walk.radiusZ; // 計算行走路徑的縱深切線方向
  character.position.set(nextX, walk.originY + Math.abs(Math.sin(cycle * 2)) * 0.025, nextZ); // 讓角色沿路行走並隨步伐微幅起伏
  character.rotation.y = Math.atan2(tangentX, tangentZ); // 讓角色面向實際行走方向
} // 結束 animateWalk 走路動畫函式

function addHazardStripes(group, half) { // 為浮島四周側面貼上黃黑警示斜紋
  const stripePositions = [[], []]; // 分別收集黑色與黃色的斜紋實例座標
  const addStripe = (colorIndex, x, y, z, rotationX, rotationY, rotationZ) => stripePositions[colorIndex].push([x, y, z, rotationX, rotationY, rotationZ]); // 將一條斜紋加入對應顏色清單
  for (let index = 0; index < 20; index += 1) { // 沿加大的平台四面排列斜紋
    const offset = -half + 0.16 + index * 0.25; // 計算每一道斜紋的位置
    if (offset > half - 0.08) continue; // 避免最後幾道斜紋超出平台邊緣
    const colorIndex = index % 2; // 依照斜紋順序交替分配兩種顏色
    addStripe(colorIndex, offset, 0.31, half + 0.035, 0, 0, -0.34); // 裝飾平台朝前的側面
    addStripe(colorIndex, offset, 0.31, -half - 0.035, 0, 0, -0.34); // 裝飾平台朝後的側面
    addStripe(colorIndex, half + 0.035, 0.31, offset, -0.34, Math.PI / 2, 0); // 裝飾平台右側面
    addStripe(colorIndex, -half - 0.035, 0.31, offset, -0.34, Math.PI / 2, 0); // 裝飾平台左側面
  } // 結束四側斜紋排列
  makeInstancedBoxes(group, [0.19, 0.44, 0.055], stripePositions[0], 0x252c2d); // 一次繪製全部黑色側面斜紋
  makeInstancedBoxes(group, [0.19, 0.44, 0.055], stripePositions[1], colors.yellow); // 一次繪製全部黃色側面斜紋
} // 結束警示斜紋裝飾函式

function addTree(group, x, z, scale = 1) { // 用圓柱與多面球組合低多邊形樹
  const ground = 0.62; // 設定樹木所在的平台地面高度
  addCircleBlocker(group, x, z, 0.34 * scale); // 設定樹幹周圍的行人避讓範圍
  makeCylinder(group, 0.13 * scale, 0.19 * scale, 0.9 * scale, [x, ground + 0.45 * scale, z], 0x8c603d, 7); // 以矮圓柱製作樹幹
  makeSphere(group, 0.72 * scale, [x, ground + 1.25 * scale, z], 0x71a879, 1); // 製作樹冠下層
  makeSphere(group, 0.57 * scale, [x + 0.08 * scale, ground + 1.78 * scale, z - 0.04 * scale], 0x8bb980, 1); // 疊上樹冠中層
  makeSphere(group, 0.4 * scale, [x - 0.1 * scale, ground + 2.2 * scale, z + 0.02 * scale], 0xa2c88a, 1); // 疊上較小的樹冠頂層
} // 結束低多邊形樹木函式

function addBench(group, x, z, rotation = 0) { // 用方塊與圓柱組合休憩長椅
  const bench = new THREE.Group(); // 建立長椅的獨立旋轉群組
  bench.position.set(x, 0.66, z); // 設定長椅在平台上的位置
  bench.rotation.y = rotation; // 調整長椅面向
  const plank = material(0xb78352); // 建立溫暖木色椅面材質
  for (let index = 0; index < 3; index += 1) makeBox(bench, [1.32, 0.09, 0.18], [0, 0.48, (index - 1) * 0.2], 0xb78352, { material: plank }); // 以木板拼出椅面
  for (const legX of [-0.48, 0.48]) { // 在椅面兩端放置椅腳
    makeCylinder(bench, 0.055, 0.075, 0.46, [legX, 0.22, 0], 0x52636a, 6); // 製作一支深灰色圓柱椅腳
    makeBox(bench, [0.1, 0.62, 0.1], [legX, 0.78, -0.16], 0x52636a); // 製作一支椅背支架
  } // 結束椅腳與椅背支架排列
  makeBox(bench, [1.3, 0.12, 0.1], [0, 0.98, -0.16], 0xb78352, { material: plank }); // 裝上木質椅背
  addBoxBlocker(group, x, z, 1.5, 0.65); // 避免角色穿過長椅與椅腳
  group.add(bench); // 將長椅加入所在浮島
} // 結束長椅製作函式

function addLamp(group, x, z) { // 用圓柱與球體組合低多邊形路燈
  const ground = 0.66; // 設定路燈基座的地面高度
  addCircleBlocker(group, x, z, 0.18); // 設定燈柱周圍的行人避讓範圍
  makeCylinder(group, 0.1, 0.15, 0.14, [x, ground + 0.07, z], 0x54666a, 8); // 製作路燈圓形底座
  makeCylinder(group, 0.045, 0.065, 1.72, [x, ground + 0.93, z], 0x53656a, 8); // 製作纖細路燈燈柱
  makeCylinder(group, 0.24, 0.14, 0.17, [x, ground + 1.85, z], 0x455b60, 8); // 製作路燈的遮光燈帽
  const bulbMaterial = new THREE.MeshStandardMaterial({ color: 0xffe6a1, emissive: 0xffc963, emissiveIntensity: nightMode ? 1.8 : 0.35, roughness: 0.4 }); // 建立會隨日夜變化的暖色燈泡材質
  const bulb = makeSphere(group, 0.15, [x, ground + 1.72, z], 0xffe6a1, 1); // 製作多面體燈泡
  bulb.material = bulbMaterial; // 套用帶有柔和自發光的燈泡材質
} // 結束路燈製作函式

function addWalker(group, parameters) { // 建立行人並註冊逐影格走路動畫
  const character = makeChibi(parameters); // 依照顏色與配件參數建立角色
  group.add(character); // 將角色放進對應主題平台
  walkers.push(character); // 加入每影格更新的行人清單
  return character; // 回傳角色以便需要時延伸設定
} // 結束行人加入函式

function addParkTheme(group) { // 製作樹木繁茂的城市公園主題
  const ground = makeBox(group, [5, 0.04, 5], [0, 0.68, 0], colors.grass); // 鋪設寬闊草地
  registerWalkSurface(ground, { platformIndex: group.userData.platformIndex }); // 登記公園地面供滑鼠點選
  makeBox(group, [0.66, 0.035, 4.95], [0, 0.72, 0], 0xe9d9b6); // 鋪設公園南北向步道
  makeBox(group, [4.95, 0.035, 0.66], [0, 0.725, 0], 0xe9d9b6); // 鋪設公園東西向步道
  makeCylinder(group, 0.58, 0.58, 0.035, [0, 0.73, -1.55], 0x68b8c2, 12); // 在步道旁設置小型圓形水池
  for (const [x, z, scale] of [[-1.85, -1.85, 0.85], [1.85, -1.85, 0.88], [-1.85, 1.85, 0.92], [1.85, 1.85, 0.8], [0, -2.02, 0.72], [0, 2.02, 0.75]]) addTree(group, x, z, scale); // 在公園四周栽種多棵樹
  addBench(group, -1.02, 0.62, 0.15); // 放置第一張公園長椅
  addBench(group, 1.02, -0.62, -0.15); // 放置第二張公園長椅
  addLamp(group, -0.9, -0.96); // 在步道旁放置路燈
  addLamp(group, 0.9, 0.96); // 在另一側步道放置路燈
  for (let index = 0; index < 10; index += 1) { // 沿步道邊緣布置彩色花朵
    const flower = new THREE.Mesh(new THREE.IcosahedronGeometry(0.095, 0), material([0xf5c777, 0xe88d91, 0xf0e49a][index % 3])); // 建立低多邊形花朵
    flower.position.set(-2.05 + (index % 5) * 0.2, 0.82, index < 5 ? -0.55 : 0.55); // 將花朵排列成兩小叢
    group.add(flower); // 將花朵加入草地
  } // 結束花叢排列
  addWalker(group, { position: [-0.32, 0.68, 0], shirtColor: 0xe98666, hairColor: 0x553b31, backpack: true, phase: 0, patrolRadiusX: 0.72, patrolRadiusZ: 0.48 }); // 安排背包遊客沿步道散步
  addWalker(group, { position: [0.34, 0.68, 0.12], shirtColor: 0x648fca, hairColor: 0x392d29, phase: 2, speed: 2.1, patrolRadiusX: 0.7, patrolRadiusZ: 0.42 }); // 安排另一位遊客在公園漫步
} // 結束公園主題建造函式

function addBuilding(group, x, z, width, depth, height, wallColor, windowColor = 0xe5d49a, rotation = 0) { // 製作附有窗戶的低多邊形城市建築
  const building = new THREE.Group(); // 建立建築獨立群組
  building.position.set(x, 0, z); // 設定建築在平台上的位置
  building.rotation.y = rotation; // 調整建築立面方向
  addBoxBlocker(group, x, z, width, depth, 0.16); // 註冊建築外牆的行人碰撞範圍
  makeBox(building, [width, height, depth], [0, 0.71 + height / 2, 0], wallColor); // 建立建築主體
  makeBox(building, [width + 0.12, 0.13, depth + 0.12], [0, 0.71 + height + 0.065, 0], 0x52636c); // 加上平坦屋頂女兒牆
  const floors = Math.floor(height / 0.45); // 依照樓高計算窗戶層數
  const columns = Math.max(2, Math.floor(width / 0.3)); // 依照樓寬計算窗戶欄數
  const frontWindows = []; // 收集正面各樓層的窗戶位置
  const sideWindows = []; // 收集側面各樓層的窗戶位置
  for (let floor = 0; floor < floors; floor += 1) { // 逐層排列建築正面的窗戶
    const y = 0.91 + floor * 0.44; // 計算窗戶所在樓層高度
    if (y > 0.71 + height - 0.18) continue; // 避免最高一層窗戶超出屋頂
    for (let column = 0; column < columns; column += 1) { // 逐欄排列正面窗戶
      const xOffset = (column - (columns - 1) / 2) * (width / (columns + 0.6)); // 計算窗戶的水平間距
      frontWindows.push([xOffset, y, depth / 2 + 0.022]); // 記錄正面窗戶座標
    } // 結束正面窗戶排列
    sideWindows.push([width / 2 + 0.022, y, 0]); // 記錄側面窗戶座標
  } // 結束樓層窗戶排列
  makeInstancedBoxes(building, [0.16, 0.2, 0.035], frontWindows, windowColor); // 以單一實例網格安裝所有正面玻璃窗
  makeInstancedBoxes(building, [0.035, 0.2, 0.16], sideWindows, windowColor); // 以單一實例網格安裝所有側面玻璃窗
  makeBox(building, [0.25, Math.min(0.48, height * 0.26), 0.045], [0, 0.71 + Math.min(0.48, height * 0.26) / 2, depth / 2 + 0.026], 0x65554b); // 在建築入口安裝深色大門
  group.add(building); // 將建築加入主題平台
  return building; // 回傳建築以便延伸裝飾
} // 結束城市建築製作函式

function addOldCityDetails(building, width, depth, height, index) { // 為舊城建築增添褪色牆面、木遮棚與陶瓦屋頂
  const roofColors = [0x9b5948, 0xa96a50, 0x805448, 0xb07a54]; // 設定褪色陶瓦的紅褐色系
  const plasterColors = [0xb69b7a, 0x8c8272, 0x9b816c]; // 設定牆面剝落後露出的舊灰泥色系
  const frontZ = depth / 2 + 0.022; // 計算建築正面裝飾的貼牆位置
  const roofTileWidth = (width + 0.1) / 3; // 計算三片屋瓦的寬度
  for (let tile = 0; tile < 3; tile += 1) { // 在平屋頂上鋪設分段陶瓦
    makeBox(building, [roofTileWidth - 0.018, 0.06, depth + 0.1], [(tile - 1) * roofTileWidth, 0.71 + height + 0.15, 0], roofColors[(index + tile) % roofColors.length]); // 以不同褪色程度呈現舊屋瓦
  } // 結束陶瓦屋頂鋪設
  makeBox(building, [Math.min(0.68, width * 0.72), 0.07, 0.26], [0, 1.24, frontZ + 0.07], index % 2 ? 0x80634d : 0x9b7254); // 在舊式店面入口上方加裝木質遮棚
  for (const side of [-1, 1]) { // 在外牆邊緣布置灰泥剝落與裂痕
    const edgeX = side * (width / 2 - 0.045); // 將牆面舊化細節移至窗戶外側
    makeBox(building, [0.065, 0.23, 0.026], [edgeX, 0.96 + (index % 2) * 0.12, frontZ], plasterColors[(index + (side > 0 ? 1 : 0)) % plasterColors.length], { castShadow: false }); // 畫出牆角斑駁剝落的灰泥
    makeBox(building, [0.025, 0.16, 0.028], [edgeX - side * 0.045, 1.2, frontZ + 0.002], 0x655e54, { rotation: [0, 0, side * 0.16], castShadow: false }); // 刻畫沿牆角延伸的細小裂痕
  } // 結束外牆斑駁細節
} // 結束舊城建築外觀裝飾函式

function addCityTheme(group, variant) { // 製作兩種各有風貌的密集城市主題
  const futuristic = variant === 1; // 判斷此平台是否為科技城
  const historic = variant === 2; // 判斷此平台是否為外觀斑駁的舊城廣場
  const trafficPlatform = group.userData.platformIndex === 1; // 判斷此平台是否需要保留通往市場橋面的通道
  const pavement = futuristic ? 0x50687a : historic ? 0x9b9383 : 0xaaaeb0; // 依主題選用科技、舊石板或一般城市鋪面
  const ground = makeBox(group, [5, 0.04, 5], [0, 0.68, 0], pavement); // 鋪設城市廣場地面
  registerWalkSurface(ground, { platformIndex: group.userData.platformIndex }); // 登記城市地面供滑鼠點選
  makeBox(group, [0.52, 0.025, 4.95], [0, 0.715, 0], futuristic ? 0x3e91a4 : historic ? 0x756b5e : 0x48525b); // 鋪設南北向城市道路
  makeBox(group, [4.95, 0.025, 0.52], [0, 0.72, 0], futuristic ? 0x3e91a4 : historic ? 0x756b5e : 0x48525b); // 鋪設東西向城市道路
  const layout = futuristic ? [ // 整理科技城的塔樓位置與高度
    [-1.62, -1.55, 0.92, 0.9, 2.05], [0, -1.65, 1.05, 0.9, 1.9], [1.62, -1.55, 0.92, 0.9, 2.2], // 配置科技城後側三座較矮高樓
    [-1.62, 1.52, 0.95, 0.9, 1.85], [2.02, -0.8, 0.5, 0.5, 1.7], [1.62, 1.52, 0.95, 0.9, 1.95] // 保留集章點與橋口空間並配置側邊科技塔
  ] : trafficPlatform ? [ // 整理交通區建築並保留北側橋面入口
    [-1.65, -1.58, 1.05, 0.95, 1.85], [1.65, -1.58, 1.05, 0.95, 1.9], // 將後排建築移至通道兩側
    [-1.65, 1.53, 1.05, 0.95, 1.8], [2.02, -0.8, 0.5, 0.5, 1.65], [1.65, 1.53, 1.05, 0.95, 1.85] // 保持中央集章點與市場橋口暢通
  ] : [ // 整理一般城市的建築位置與高度
    [-1.65, -1.58, 1.05, 0.95, 1.85], [0, -1.65, 1.1, 0.92, 2.05], [1.65, -1.58, 1.05, 0.95, 1.9], // 配置傳統城市後側的較矮建築
    [-1.65, 1.53, 1.05, 0.95, 1.8], [2.02, -0.8, 0.5, 0.5, 1.65], [1.65, 1.53, 1.05, 0.95, 1.85] // 保留中央集章點與橋口視線並配置側邊建築
  ]; // 結束城市建築配置
  const cityColors = futuristic ? [0x5683a0, 0x52718e, 0x5395a5, 0x647b9b, 0x4c8799, 0x627d9c] : historic ? [0xa47e67, 0x8e8879, 0xb39370, 0x88796b, 0x92907c, 0x9d755f] : [0xc47e67, 0x8e9ba8, 0xd4ad78, 0xa97768, 0x8c9f96, 0xc18a6c]; // 依照主題選擇建築外牆色
  layout.forEach((item, index) => { // 依照平台配置建造各棟主題建築
    const building = addBuilding(group, item[0], item[1], item[2], item[3], item[4], cityColors[index], futuristic ? 0x9de8ef : historic ? 0xc8ad82 : 0xf0d99c, index % 2 ? 0.04 : -0.035); // 建造環繞廣場的六棟建築
    if (historic) addOldCityDetails(building, item[2], item[3], item[4], index); // 為舊城建築加上陶瓦、遮棚與斑駁牆面
  }); // 結束主題建築建造
  if (futuristic) { // 為科技城增添科幻裝置
    makeCylinder(group, 0.58, 0.58, 0.035, [0, 0.755, 0], 0x51c4d2, 12); // 製作中央發光圓形交通廣場
    makeCylinder(group, 0.4, 0.4, 0.045, [0, 0.78, 0], 0x253d60, 12); // 在圓形廣場內嵌深色全息平台
    for (const x of [-1.08, 1.08]) { // 在全息平台兩側建立科技資料柱
      makeBox(group, [0.08, 1.2, 0.08], [x, 1.32, 0], 0x53c6d6); // 設置發出青色光芒的資料柱
      makeSphere(group, 0.13, [x, 1.96, 0], 0x9af8f0, 1).material.emissive.set(0x3fc9da); // 在資料柱頂端安裝發光感測器
    } // 結束資料柱與感測器製作
    const portalMaterial = new THREE.MeshStandardMaterial({ color: 0x65e5e8, emissive: 0x238eaa, emissiveIntensity: 0.9, metalness: 0.18, roughness: 0.38 }); // 建立具有自發光的全息傳送門材質
    const portal = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.045, 8, 28), portalMaterial); // 建立中央科技全息環
    portal.position.set(0, 1.35, -0.82); // 將全息環放在集章點後方以保留視線
    group.add(portal); // 將全息環加入科技城廣場
    makeBox(group, [0.82, 0.08, 0.24], [0, 0.82, -0.82], 0x263e60); // 為全息傳送門製作低矮控制台
    makeCylinder(group, 0.12, 0.2, 0.66, [0, 1.16, -1.82], 0x456e93, 8); // 建立科技城後側的訊號塔
    const beaconLight = makeSphere(group, 0.16, [0, 1.58, -1.82], 0x8bf7ed, 1); // 製作訊號塔頂端的球形訊號燈
    beaconLight.material.emissive.set(0x38cadb); // 讓訊號燈呈現柔和的青色光芒
    makeBox(group, [0.1, 0.1, 0.1], [0, 1.4, -0.82], 0xffd66e); // 在廣場一側放置導航燈
  } else { // 為傳統城市加入街道細節
    for (let index = -2; index <= 2; index += 1) { // 在路口兩側鋪設行人穿越線
      makeBox(group, [0.09, 0.012, 0.34], [index * 0.16, 0.738, -0.43], 0xf6e8bd, { castShadow: false }); // 標示南側斑馬線
      makeBox(group, [0.09, 0.012, 0.34], [index * 0.16, 0.738, 0.43], 0xf6e8bd, { castShadow: false }); // 標示北側斑馬線
    } // 結束人行穿越線標記
  } // 結束城市主題裝飾
  addLamp(group, -0.86, 0.86); // 在城市路口放置路燈
  addWalker(group, { position: [-0.38, 0.68, -0.18], shirtColor: futuristic ? 0x4dd0c6 : 0xe57d63, hairColor: 0x3d302b, helmet: futuristic, helmetColor: futuristic ? 0x52d5dd : 0xf3bd45, backpack: true, phase: variant * 1.7, patrolRadiusX: 0.62, patrolRadiusZ: 0.55 }); // 安排城市居民沿中央路口行走
  addWalker(group, { position: [0.4, 0.68, 0.22], shirtColor: futuristic ? 0x9f87d8 : 0x6396ca, hairColor: 0x593d31, phase: variant * 1.5 + 2.4, speed: 2.2, patrolRadiusX: 0.6, patrolRadiusZ: 0.56 }); // 安排另一位行人穿越廣場
} // 結束城市主題建造函式

function addCountryTheme(group) { // 製作有農舍、菜田與圍籬的鄉村主題
  const ground = makeBox(group, [5, 0.04, 5], [0, 0.68, 0], 0x8dbb75); // 鋪設鄉村草地
  registerWalkSurface(ground, { platformIndex: group.userData.platformIndex }); // 登記鄉村地面供滑鼠點選
  makeBox(group, [0.58, 0.03, 4.8], [0, 0.72, 0.4], 0xd7c394); // 鋪設通往農舍的泥土小徑
  addHouse(group, -1.05, -1.28, 1, 0xf0e0bd, 0xb65f4e); // 在鄉村左側建造紅瓦農舍
  makeBox(group, [1.08, 0.74, 0.9], [1.15, 1.08, -1.32], 0xb9694f); // 建造紅色農具倉庫
  addBoxBlocker(group, 1.15, -1.32, 1.08, 0.9, 0.16); // 註冊農具倉庫的行人碰撞範圍
  makeBox(group, [1.18, 0.12, 0.98], [1.15, 1.5, -1.32], 0x8c4e42, { rotation: [0, 0, 0.24] }); // 裝上倉庫屋頂
  makeCylinder(group, 0.31, 0.31, 0.9, [2.05, 1.15, -1.42], 0xd7d5c9, 10); // 建造鄉間穀倉筒倉
  addCircleBlocker(group, 2.05, -1.42, 0.38); // 註冊穀倉筒倉的行人碰撞範圍
  makeBox(group, [0.72, 0.04, 0.72], [-1.25, 0.72, 1.25], 0x684d3c); // 圍出小片菜圃
  for (let row = 0; row < 4; row += 1) { // 排列四列綠色菜苗
    for (let plant = 0; plant < 4; plant += 1) makeSphere(group, 0.1, [-1.5 + plant * 0.17, 0.85, 0.99 + row * 0.16], 0x4f9855, 0); // 種下低矮多面菜苗
  } // 結束菜圃作物排列
  for (const x of [-2.18, -1.45, 1.35, 2.18]) makeBox(group, [0.08, 0.46, 0.08], [x, 0.91, 2.05], 0x9a7049); // 沿鄉村平台前緣設置木圍籬柱
  makeBox(group, [2.9, 0.07, 0.07], [0, 0.87, 2.05], 0xa77b4f); // 連接木圍籬上橫桿
  makeBox(group, [2.9, 0.07, 0.07], [0, 0.69, 2.05], 0xa77b4f); // 連接木圍籬下橫桿
  addTree(group, 1.82, 0.88, 0.86); // 在農舍旁栽種一棵果樹
  addTree(group, -2.05, -1.1, 0.72); // 在鄉村小路旁栽種一棵小樹
  addWalker(group, { position: [0.2, 0.68, 0.2], shirtColor: 0x719b61, hairColor: 0x574338, backpack: true, backpackColor: 0xc68a42, phase: 1.2, patrolRadiusX: 0.74, patrolRadiusZ: 0.65 }); // 安排背著背包的村民沿小路散步
  addWalker(group, { position: [0.3, 0.68, 0.45], shirtColor: 0xd18460, hairColor: 0x49332d, helmet: true, helmetColor: 0xe2be55, phase: 3.7, speed: 2.1, patrolRadiusX: 0.7, patrolRadiusZ: 0.6 }); // 安排戴安全帽的農務工作者走動
  addWalker(group, { position: [-0.62, 0.68, 0.2], shirtColor: 0xf4f1e8, hairColor: 0x514136, helmet: true, helmetColor: 0xd7433d, phase: 5.1, speed: 1.8, patrolRadiusX: 0.52, patrolRadiusZ: 0.32 }); // 安排穿白衣並戴紅色安全帽的村落居民
} // 結束鄉村主題建造函式

function addHouse(group, x, z, scale, wallColor, roofColor) { // 建造一間帶斜屋頂的低多邊形農舍
  const house = new THREE.Group(); // 建立農舍獨立群組
  house.position.set(x, 0, z); // 設定農舍在草地上的位置
  addBoxBlocker(group, x, z, 1.2 * scale, 1.1 * scale, 0.16); // 註冊農舍外牆的行人碰撞範圍
  makeBox(house, [1.2 * scale, 0.9 * scale, 1.1 * scale], [0, 1.16 * scale, 0], wallColor); // 建立農舍淺色牆身
  makeBox(house, [0.28 * scale, 0.5 * scale, 0.05], [0.22 * scale, 0.95 * scale, 0.58 * scale], 0x654b3e); // 安裝面向小路的木門
  makeBox(house, [0.28 * scale, 0.25 * scale, 0.045], [-0.3 * scale, 1.28 * scale, 0.58 * scale], 0x88c5d0); // 安裝農舍正面窗戶
  makeBox(house, [0.9 * scale, 0.13 * scale, 1.32 * scale], [-0.28 * scale, 1.68 * scale, 0], roofColor, { rotation: [0, 0, -0.52] }); // 鋪設斜屋頂左半面
  makeBox(house, [0.9 * scale, 0.13 * scale, 1.32 * scale], [0.28 * scale, 1.68 * scale, 0], roofColor, { rotation: [0, 0, 0.52] }); // 鋪設斜屋頂右半面
  group.add(house); // 將農舍放入鄉村平台
} // 結束農舍建造函式

function addMarketAuntie(group) { // 建立灰髮、圍裙與菜籃造型的年長市場阿姨
  const auntie = makeChibi({ position: [0.35, 0.68, 0.55], shirtColor: 0x8d6a86, hairColor: 0xaaa19b, skinColor: 0xe2bda5, pantsColor: 0x625e70, scale: 0.86, phase: 1.4, speed: 1.35, patrolRadiusX: 0.24, patrolRadiusZ: 0.16, name: "市場阿姨" }); // 以 makeChibi 建立灰髮年長角色
  group.add(auntie); // 將市場阿姨放在攤位旁
  walkers.push(auntie); // 加入市場阿姨的走路動畫
  makeSphere(auntie, 0.085, [0, 1.19, -0.13], 0xaaa19b, 0); // 在後腦加上灰髮髮髻以呈現年長造型
  makeBox(auntie, [0.25, 0.3, 0.04], [0, 0.63, 0.17], 0xf0e9da, { castShadow: false }); // 在胸前加上淺色市場圍裙
  makeBox(auntie, [0.2, 0.15, 0.14], [0.28, 0.44, 0.18], 0xc8924f, { castShadow: false }); // 在阿姨手邊放置裝滿蔬果的菜籃
  makeBox(auntie, [0.2, 0.025, 0.025], [0.28, 0.53, 0.18], 0x77583b, { castShadow: false }); // 為菜籃加上提把
} // 結束市場阿姨角色建造函式

function addMarketTheme(group) { // 建造有蔬果攤位與市場阿姨的市場平台
  const ground = makeBox(group, [5, 0.04, 5], [0, 0.68, 0], 0xc9ae87); // 鋪設溫暖土色的市場廣場
  registerWalkSurface(ground, { platformIndex: group.userData.platformIndex }); // 登記市場地面供滑鼠點選
  makeBox(group, [0.78, 0.035, 4.8], [0, 0.72, 0.2], 0xe9d9b8); // 鋪設穿越市場中央的步行通道
  const stalls = [ // 設定四座蔬果攤的遮棚、商品與攤販造型
    { x: -1.42, z: -1.08, canopyColor: 0xd76b5d, produceColors: [0x59a84f, 0x7dbb50, 0xe05243], shirtColor: 0x648f5d, hairColor: 0x49362c, phase: 0.8 }, // 設定後排綠衣蔬菜攤販與新鮮青菜
    { x: 1.42, z: -1.08, canopyColor: 0x4f9487, produceColors: [0xd95c4d, 0xf2bb46, 0xb4608e], shirtColor: 0xd98b5f, hairColor: 0x49352f, phase: 3.1 }, // 設定後排橘衣水果攤販與繽紛水果
    { x: -1.42, z: 1.08, canopyColor: 0x72954f, produceColors: [0x4c9c45, 0x87b84c, 0xe6a43b], shirtColor: 0x6e8e58, hairColor: 0x44342d, phase: 1.9 }, // 在前排新增綠色蔬菜攤與蔬果攤販
    { x: 1.42, z: 1.08, canopyColor: 0xc48b53, produceColors: [0xe47b3d, 0xc94c45, 0xe6c64e], shirtColor: 0xc88955, hairColor: 0x554039, phase: 4.4 } // 在前排新增橘色水果攤與蔬果攤販
  ]; // 結束攤位商品與攤販資料
  stalls.forEach(({ x, z, canopyColor, produceColors, shirtColor, hairColor, phase }) => { // 逐一建造市場攤位與攤販
    makeBox(group, [1.15, 0.48, 0.72], [x, 0.98, z], 0x916b4c); // 製作木質蔬果展示櫃
    addBoxBlocker(group, x, z, 1.15, 0.72, 0.12); // 避免玩家穿過市場展示櫃
    for (const sideX of [-0.5, 0.5]) { // 在遮棚兩側設置支撐柱
      makeBox(group, [0.07, 0.98, 0.07], [x + sideX, 1.24, z], 0x795b43); // 製作市場攤位木柱
    } // 結束攤位支柱排列
    makeBox(group, [1.35, 0.13, 0.92], [x, 1.78, z], canopyColor); // 製作鮮明的市場遮棚
    makeBox(group, [0.72, 0.22, 0.06], [x, 1.48, z + 0.39], canopyColor); // 在攤位前方掛上彩色招牌
    for (let item = 0; item < 5; item += 1) { // 在櫃檯上排列不同顏色的新鮮蔬果
      makeSphere(group, 0.11, [x - 0.4 + item * 0.2, 1.3, z + 0.18], produceColors[item % produceColors.length], 0); // 擺放一顆低多邊形蔬果
    } // 結束攤位蔬果排列
    const vendor = addWalker(group, { position: [x, 0.68, z - 0.7], shirtColor, hairColor, pantsColor: 0x554d49, phase, speed: 1.1, patrolRadiusX: 0.06, patrolRadiusZ: 0.025 }); // 安排攤販在櫃檯後方招呼客人
    makeBox(vendor, [0.25, 0.3, 0.04], [0, 0.63, 0.17], 0xf0e9da, { castShadow: false }); // 為攤販加上淺色圍裙
  }); // 結束市場攤位建造
  addMarketAuntie(group); // 安排年長阿姨在市場中央照看攤位
} // 結束市場主題建造函式

function addPlatform(island, index) { // 建造一座有裝飾與設施的浮島
  const group = new THREE.Group(); // 建立浮島專屬的場景群組
  group.position.set(island.x, 0, island.z); // 將浮島放在指定的水平座標
  group.userData.platformIndex = index; // 記錄平台編號供導航與點地操作使用
  const darkBase = material(0x59666a); // 建立平台深灰色基座材質
  makeBox(group, [5.2, 0.48, 5.2], [0, 0.3, 0], 0x59666a, { material: darkBase }); // 建立腹地加大的方形浮島基座
  makeBox(group, [5.24, 0.12, 5.24], [0, 0.58, 0], colors.sand); // 鋪設加寬的淺沙色平台表面
  addHazardStripes(group, 2.6); // 為加大的平台四周加上黃黑斜紋
  if (index === 0) addParkTheme(group); // 將第一座平台建造成綠意豐富的公園
  if (index === 1) addCityTheme(group, 0); // 將第二座平台建造成交通區街景
  if (index === 2) addCityTheme(group, 2); // 將第三座平台建造成外觀斑駁的舊城廣場
  if (index === 3) addCityTheme(group, 1); // 將第四座平台建造成科技城
  if (index === 4) addCountryTheme(group); // 將第五座平台建造成鄉村農地
  if (index === 5) addMarketTheme(group); // 將第六座平台建造成市場
  scene.add(group); // 將完成的浮島加入場景
} // 結束單座浮島建造函式

function addBridge(start, end, startIndex, endIndex) { // 建造連接指定兩座平台的黃色欄杆橋
  const dx = end.x - start.x; // 計算橋樑的水平位移
  const dz = end.z - start.z; // 計算橋樑的縱深位移
  const distance = Math.hypot(dx, dz); // 計算相鄰浮島中心之間的距離
  const edgeDistance = 2.6 / Math.max(Math.abs(dx / distance), Math.abs(dz / distance)); // 依照加大平台尺寸計算橋樑離開邊緣的位置
  const bridgeLength = Math.max(0.9, distance - edgeDistance * 2 + 0.1); // 計算橋面長度並保留可靠的連接距離
  const bridge = new THREE.Group(); // 建立橋樑專屬場景群組
  bridge.position.set((start.x + end.x) / 2, 0, (start.z + end.z) / 2); // 將橋樑放在兩座浮島中間
  bridge.rotation.y = -Math.atan2(dz, dx); // 將橋樑長軸轉向下一座浮島
  const bridgeDeck = makeBox(bridge, [bridgeLength, 0.16, 0.9], [0, 0.63, 0], 0xd7bd7e); // 鋪設加寬的淺木色橋面
  const bridgeIndex = bridgePaths.length; // 取得此橋樑在導航清單中的編號
  registerWalkSurface(bridgeDeck, { bridgeIndex }); // 登記橋面供滑鼠 Raycaster 點選
  bridgePaths.push({ x: bridge.position.x, z: bridge.position.z, unitX: dx / distance, unitZ: dz / distance, length: bridgeLength, platformIndices: [startIndex, endIndex] }); // 保存橋面方向、長度與兩端平台編號
  const railColor = colors.yellow; // 設定欄杆使用明亮黃色
  for (const side of [-1, 1]) { // 沿著橋面兩側裝設欄杆
    for (const along of [-bridgeLength / 2 + 0.08, 0, bridgeLength / 2 - 0.08]) { // 在橋頭與橋中央分布欄杆柱
      makeCylinder(bridge, 0.045, 0.055, 0.82, [along, 1.08, side * 0.42], railColor, 7); // 製作黃色直立欄杆柱
    } // 結束欄杆柱排列
    makeBox(bridge, [bridgeLength + 0.12, 0.085, 0.085], [0, 1.48, side * 0.42], railColor); // 安裝連續黃色上扶手
  } // 結束橋樑兩側欄杆
  scene.add(bridge); // 將橋樑加入場景
} // 結束橋樑建造函式

function platformAt(x, z) { // 判斷世界座標是否位於某一座方形平台
  return islands.findIndex((island) => Math.abs(x - island.x) <= 2.45 && Math.abs(z - island.z) <= 2.45); // 回傳所在平台編號或 -1
} // 結束平台位置判斷函式

function bridgeAt(x, z) { // 判斷世界座標是否位於某一座橋面
  return bridgePaths.findIndex((bridge) => { // 逐一檢查橋面範圍
    const dx = x - bridge.x; // 計算座標相對橋中心的水平位移
    const dz = z - bridge.z; // 計算座標相對橋中心的縱深位移
    const along = dx * bridge.unitX + dz * bridge.unitZ; // 計算沿橋長軸的距離
    const across = -dx * bridge.unitZ + dz * bridge.unitX; // 計算偏離橋面中心線的距離
    return Math.abs(along) <= bridge.length / 2 + 0.34 && Math.abs(across) <= 0.45 - playerRadius; // 僅允許角色留在橋面安全區
  }); // 結束橋面範圍搜尋
} // 結束橋面位置判斷函式

function isWalkableAt(x, z) { // 確認角色所在位置有平台或橋面承托
  return platformAt(x, z) !== -1 || bridgeAt(x, z) !== -1; // 拒絕沒有地板的水面座標
} // 結束可行走地面判斷函式

function collidesAt(x, z) { // 檢查主角是否會碰撞到樹木或建築
  return blockers.some((blocker) => { // 逐一檢查已註冊的場景障礙
    if (blocker.radius !== undefined) return Math.hypot(x - blocker.x, z - blocker.z) < blocker.radius + playerRadius; // 用圓形範圍檢查樹木與路燈
    const nearestX = THREE.MathUtils.clamp(x, blocker.x - blocker.halfX, blocker.x + blocker.halfX); // 取得矩形障礙最近的水平邊界點
    const nearestZ = THREE.MathUtils.clamp(z, blocker.z - blocker.halfZ, blocker.z + blocker.halfZ); // 取得矩形障礙最近的縱深邊界點
    return Math.hypot(x - nearestX, z - nearestZ) < playerRadius; // 用角色半徑避開矩形障礙的邊角
  }); // 結束障礙碰撞搜尋
} // 結束障礙碰撞判斷函式

function canOccupy(x, z) { // 同時檢查腳下地面與障礙物碰撞
  return isWalkableAt(x, z) && !collidesAt(x, z); // 僅允許角色走在安全的平台或橋面上
} // 結束角色移動位置檢查函式

function closestPlatformIndex(x, z) { // 找出距離角色最近的平台中心
  return islands.reduce((closest, island, index) => { // 比較每座平台中心到角色的距離
    const distance = Math.hypot(x - island.x, z - island.z); // 計算目前平台的水平距離
    return distance < closest.distance ? { index, distance } : closest; // 保留目前最近的平台編號
  }, { index: 0, distance: Infinity }).index; // 回傳最近的平台編號
} // 結束最近平台搜尋函式

function appendIslandWaypoints(route, startIndex, targetIndex) { // 沿平台順序產生橋面導航節點
  if (startIndex === targetIndex) return; // 同一座平台不需要跨橋路徑
  const previous = new Map([[startIndex, null]]); // 記錄廣度優先搜尋中每座平台的前一個節點
  const pending = [startIndex]; // 建立待搜尋的平台佇列
  for (let cursor = 0; cursor < pending.length && !previous.has(targetIndex); cursor += 1) { // 搜尋直到找到目標平台或沒有可達路徑
    const currentIndex = pending[cursor]; // 讀取目前處理的平台編號
    bridgePaths.forEach((bridge, bridgeIndex) => { // 檢查目前平台連接的每座橋
      const [start, end] = bridge.platformIndices; // 讀取橋樑兩端的平台編號
      const nextIndex = start === currentIndex ? end : end === currentIndex ? start : null; // 找出橋樑另一端的平台
      if (nextIndex !== null && !previous.has(nextIndex)) { // 只將尚未拜訪的平台加入搜尋
        previous.set(nextIndex, { platformIndex: currentIndex, bridgeIndex }); // 保存回溯路徑所需的前置節點與橋樑
        pending.push(nextIndex); // 將新平台加入待搜尋佇列
      } // 結束平台拜訪狀態判斷
    }); // 結束目前平台的連橋檢查
  } // 結束平台圖廣度優先搜尋
  if (!previous.has(targetIndex)) return; // 沒有連通路徑時不產生錯誤的導航節點
  const steps = []; // 收集從起點到目標的橋樑與平台順序
  let currentIndex = targetIndex; // 從目標平台開始回溯路徑
  while (currentIndex !== startIndex) { // 持續回溯直到抵達起點
    const step = previous.get(currentIndex); // 取得目前平台的前置平台與橋樑
    steps.unshift({ bridge: bridgePaths[step.bridgeIndex], platformIndex: currentIndex }); // 將此段路徑加到順序開頭
    currentIndex = step.platformIndex; // 退回前一座平台繼續回溯
  } // 結束導航路徑回溯
  steps.forEach(({ bridge, platformIndex }) => { // 依照起點到目標順序建立導航路徑
    route.push({ x: bridge.x, z: bridge.z }); // 將橋樑中心加入導航路徑
    route.push({ x: islands[platformIndex].x, z: islands[platformIndex].z }); // 將橋樑另一端平台中心加入導航路徑
  }); // 結束橋面與平台導航節點建立
} // 結束跨島路徑建立函式

function navigateTo(x, z, platformIndex = null, bridgeIndex = null) { // 將滑鼠或集章目標轉成可走的跨島路徑
  if (!player || !canOccupy(x, z)) return; // 忽略水面或障礙物內的目標位置
  const route = []; // 建立這次導航的路徑節點
  const startIndex = closestPlatformIndex(player.position.x, player.position.z); // 從主角目前最近的平台開始規劃
  if (platformIndex !== null) appendIslandWaypoints(route, startIndex, platformIndex); // 先依序通過所有必要平台與橋樑
  if (bridgeIndex !== null) { // 當目標位於橋面時先走到最近的一端
    const bridge = bridgePaths[bridgeIndex]; // 取得目標橋樑的導航資料
    const [leftIndex, rightIndex] = bridge.platformIndices; // 取得橋樑兩端的平台編號
    const leftDistance = Math.hypot(player.position.x - islands[leftIndex].x, player.position.z - islands[leftIndex].z); // 計算主角到左端平台的距離
    const rightDistance = Math.hypot(player.position.x - islands[rightIndex].x, player.position.z - islands[rightIndex].z); // 計算主角到右端平台的距離
    const nearestEnd = leftDistance <= rightDistance ? leftIndex : rightIndex; // 選擇距離主角最近的橋端平台
    appendIslandWaypoints(route, startIndex, nearestEnd); // 先導航到目標橋樑最近的一端
  } // 結束橋面目標路徑建立
  route.push({ x, z }); // 將最後點擊或集章地點加入路徑
  playerRoute = route; // 套用新的主角行走路徑
  playerRouteIndex = 0; // 從第一個導航節點開始前進
} // 結束滑鼠目標導航函式

function createStamps() { // 建立分布在六座平台上的答題集章圈與地點資料
  const definitions = [ // 定義六個景點及各自輪替的數學題目
    { platformIndex: 0, x: 0, z: 0.9, name: "海風公園", description: "在林蔭步道與湖畔休息，享受海風。", questions: [{ prompt: "7 + 5 = ?", options: ["10", "11", "12", "13"], answer: 2 }, { prompt: "18 - 9 = ?", options: ["7", "8", "9", "10"], answer: 2 }] }, // 設定公園集章點與題目
    { platformIndex: 1, x: 0, z: 0, name: "中央街區", description: "拜訪熱鬧商圈，欣賞街角建築與城市人潮。", questions: [{ prompt: "6 × 4 = ?", options: ["20", "22", "24", "26"], answer: 2 }, { prompt: "32 ÷ 4 = ?", options: ["6", "7", "8", "9"], answer: 2 }] }, // 設定第一座城市集章點與題目
    { platformIndex: 2, x: 0, z: 0, name: "舊城廣場", description: "穿越第二座城市，探索廣場周邊的街景。", questions: [{ prompt: "15 + 8 = ?", options: ["21", "22", "23", "24"], answer: 2 }, { prompt: "5 × 7 = ?", options: ["30", "35", "40", "45"], answer: 1 }] }, // 設定第二座城市集章點與題目
    { platformIndex: 3, x: 0, z: 0.85, name: "未來科技城", description: "走進高樓林立的科技城，發現發光的城市中樞。", questions: [{ prompt: "36 ÷ 6 = ?", options: ["5", "6", "7", "8"], answer: 1 }, { prompt: "14 + 19 = ?", options: ["31", "32", "33", "34"], answer: 2 }] }, // 設定科技城集章點與題目
    { platformIndex: 4, x: 0, z: 0.95, name: "田園村落", description: "沿著農田小徑造訪農舍、菜圃與鄉間果樹。", questions: [{ prompt: "50 - 17 = ?", options: ["31", "32", "33", "34"], answer: 2 }, { prompt: "8 × 3 = ?", options: ["21", "24", "27", "32"], answer: 1 }] }, // 設定鄉村集章點與題目
    { platformIndex: 5, x: 0, z: 0.9, name: "市場", description: "逛逛蔬果攤位，向市場阿姨問候並挑選新鮮食材。", questions: [{ prompt: "24 ÷ 3 = ?", options: ["6", "7", "8", "9"], answer: 2 }, { prompt: "9 × 6 = ?", options: ["45", "54", "63", "72"], answer: 1 }] } // 設定市場集章點與題目
  ]; // 結束景點資料定義
  definitions.forEach((definition, index) => { // 為每個地點建立地面集章圖示
    const x = islands[definition.platformIndex].x + definition.x; // 換算集章點的世界水平座標
    const z = islands[definition.platformIndex].z + definition.z; // 換算集章點的世界縱深座標
    const discMaterial = new THREE.MeshStandardMaterial({ color: 0xff963f, roughness: 0.58 }); // 建立答對後顯示的實心橘色圓圈材質
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.022, 28), discMaterial); // 建立可供角色走入的橘色集章圓圈
    disc.position.set(x, 0.724, z); // 將集章圓圈放在平台表面上方
    const ringMaterial = material(0xff963f, 0.4); // 建立清楚可見的橘色圓環材質
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.035, 7, 28), ringMaterial); // 建立集章圓圈的亮色邊線
    ring.rotation.x = -Math.PI / 2; // 將圓環旋轉成水平地面方向
    ring.position.set(x, 0.746, z); // 將圓環對齊半透明圓盤
    disc.receiveShadow = true; // 讓圓圈接收場景陰影
    disc.visible = false; // 答對題目之前只顯示空心橘色圓環
    scene.add(disc); // 將地面集章圈加入場景
    scene.add(ring); // 將橘色圓環加入場景
    stamps.push({ ...definition, index, x, z, stamped: false, attempts: 0, firstTryCorrect: false, questionIndex: 0, awaitingExit: false, disc, discMaterial, ringMaterial, labelBounds: null }); // 保存答題進度、外觀與標籤位置
  }); // 結束集章點建立
} // 結束集章點建立函式

function showQuiz(p, stamp) { // 顯示目前地點的數學選擇題
  activeQuizStamp = stamp; // 設定作答中的集章地點
  stamp.awaitingExit = true; // 避免關閉題目後在原地立刻重複觸發
  answerFeedback = ""; // 清除先前的作答圖示
  const question = stamp.questions[stamp.questionIndex]; // 讀取此地點目前輪到的題目
  quizPanel.html(""); // 清除前一次題目與選項
  const heading = p.createP(`${stamp.name}・數學挑戰`); // 建立題目地點標題
  heading.parent(quizPanel); // 將標題放入題目卡片
  heading.addClass("quiz-title"); // 套用題目標題樣式
  const prompt = p.createP(question.prompt); // 建立數學題目文字
  prompt.parent(quizPanel); // 將題目放入題目卡片
  prompt.addClass("quiz-question"); // 套用題目文字樣式
  const options = p.createDiv(); // 建立四個選項的容器
  options.parent(quizPanel); // 將選項容器放入題目卡片
  options.addClass("quiz-options"); // 套用選項排列樣式
  question.options.forEach((option, optionIndex) => { // 建立四個可操作的答案按鈕
    const button = p.createButton(option); // 建立單一答案按鈕
    button.parent(options); // 將答案按鈕放入選項容器
    button.addClass("quiz-option"); // 套用答案按鈕樣式
    button.mousePressed(() => answerQuiz(p, stamp, optionIndex)); // 選擇答案後判斷正誤
  }); // 結束答案按鈕建立
  quizPanel.show(); // 顯示數學題目卡片
} // 結束題目顯示函式

function answerQuiz(p, stamp, optionIndex) { // 判斷數學選擇題答案並更新集章狀態
  if (activeQuizStamp !== stamp) return; // 忽略已關閉題目的重複操作
  stamp.attempts += 1; // 記錄此集章點已作答次數
  const correct = optionIndex === stamp.questions[stamp.questionIndex].answer; // 比對所選答案與正確選項
  activeQuizStamp = null; // 結束目前的作答狀態
  quizPanel.hide(); // 作答後立即收起題目
  answerFeedback = correct ? "✓" : "✕"; // 以勾叉回饋答題結果
  answerFeedbackUntil = p.millis() + 1100; // 短暫顯示作答結果圖示
  if (correct) { // 答對時完成該地點集章
    stamp.stamped = true; // 記錄此地點已答對
    stamp.firstTryCorrect = stamp.attempts === 1; // 記錄是否第一次進入答題就答對
    stamp.disc.visible = true; // 將空心橘色圓環改為實心橘色圓圈
    currentDescription = stamp.description; // 顯示剛完成地點的景點介紹
    completed = stamps.every((item) => item.stamped); // 檢查六個地點是否都已答對
    firstTryCorrectCount = stamps.filter((item) => item.firstTryCorrect).length; // 更新第一次就答對的題數
    if (MP && MP.joined) { // 僅在多人連線已加入房間時同步答題結果
      MP.progress(stamps.filter((item) => item.stamped).length, firstTryCorrectCount); // 將正確題數與首次答對題數回報給共用伺服器
      MP.send("stamp-answer", { stampName: stamp.name, correct: true, firstTry: stamp.firstTryCorrect }); // 以官方自訂訊息通知同房玩家答題成功
    } // 結束多人答題進度同步
    return; // 答對後保留目前題目索引並結束本次判斷
  } else if (MP && MP.joined) { // 答錯時也讓同房玩家知道目前答題動態
    MP.send("stamp-answer", { stampName: stamp.name, correct: false, firstTry: false }); // 以官方自訂訊息通知同房玩家答錯
  } // 結束答對處理
  stamp.questionIndex = (stamp.questionIndex + 1) % stamp.questions.length; // 答錯後保留下次造訪要顯示的新題目
} // 結束答案判斷函式

function updateStampProgress(p) { // 當主角走入未完成的集章圓圈時顯示題目
  stamps.forEach((stamp) => { // 逐一檢查尚未完成的地點
    const distance = Math.hypot(player.position.x - stamp.x, player.position.z - stamp.z); // 計算主角與集章點的距離
    if (stamp.awaitingExit && distance > 0.75) stamp.awaitingExit = false; // 離開集章點後允許下次重新出題
    if (!stamp.stamped && !activeQuizStamp && !stamp.awaitingExit && distance <= 0.47) showQuiz(p, stamp); // 進入未完成地點時開始答題
  }); // 結束集章狀態更新
  completed = stamps.length > 0 && stamps.every((stamp) => stamp.stamped); // 檢查是否已收齊全部六個印章
} // 結束集章進度更新函式

function appendMultiplayerChat(name, text, isSystem = false) { // 以純文字安全顯示聊天與多人遊戲事件
  if (!multiplayerChatLog || typeof text !== "string") return; // 聊天介面尚未建立或訊息格式無效時略過
  const entry = document.createElement("div"); // 建立單一聊天訊息元素
  entry.className = isSystem ? "mp-chat-message system" : "mp-chat-message"; // 依一般聊天或系統通知套用樣式
  entry.textContent = isSystem ? text : `${name || "玩家"}：${text}`; // 使用純文字避免將玩家訊息當作 HTML 執行
  multiplayerChatLog.elt.appendChild(entry); // 將訊息加入聊天紀錄
  while (multiplayerChatLog.elt.children.length > 30) multiplayerChatLog.elt.firstElementChild.remove(); // 限制保留訊息數避免聊天面板持續膨脹
  multiplayerChatLog.elt.scrollTop = multiplayerChatLog.elt.scrollHeight; // 將聊天紀錄捲動至最新訊息
} // 結束聊天訊息顯示函式

function colorValue(hexColor) { // 將顏色挑選器的十六進位字串轉成數值
  return Number.parseInt(String(hexColor).replace("#", ""), 16); // 回傳可安全透過多人訊息傳送的顏色數值
} // 結束顏色轉換函式

function applyRemoteAvatarProfile(playerId, profile) { // 套用另一位玩家分享的角色配色
  if (!profile || !["shirtColor", "hairColor", "pantsColor"].every((key) => Number.isInteger(profile[key]) && profile[key] >= 0 && profile[key] <= 0xffffff)) return; // 驗證自訂外觀的顏色數值範圍
  remoteAvatarProfiles.set(playerId, profile); // 保存外觀資料以供模型建立或重新加入時使用
  const remote = remotePlayers.get(playerId); // 取得對應的遠端角色模型
  if (!remote) return; // 角色尚未建立時等待玩家清單事件
  remote.model.traverse((part) => { // 逐一尋找角色上衣、頭髮與褲子網格
    const color = profile[`${part.userData.avatarPart}Color`]; // 依照網格標記取得對應外觀顏色
    if (part.isMesh && color !== undefined && part.material && part.material.color) part.material.color.setHex(color); // 套用通過驗證的角色部位顏色
  }); // 結束遠端角色部位配色
} // 結束遠端外觀套用函式

function sendLocalAvatarProfile() { // 將本機玩家選擇的配色分享給同房玩家
  if (MP && MP.joined && localAvatarProfile) MP.send("avatar-profile", localAvatarProfile); // 使用老師多人工具傳送外觀而不直接操作 Socket.IO
} // 結束本機外觀分享函式

function renderMultiplayerPlayers(list) { // 顯示目前房間內玩家與伺服器答題進度
  if (!multiplayerPlayers) return; // 多人介面尚未建立時略過
  multiplayerPlayers.elt.replaceChildren(); // 清除上一輪的玩家清單
  const ordered = list.slice().sort((first, second) => Number(Boolean(second.done)) - Number(Boolean(first.done)) || (Number(second.n) || 0) - (Number(first.n) || 0)); // 先顯示已完成者再依答對數排序
  ordered.forEach((person) => { // 逐一建立玩家名稱與進度
    const row = document.createElement("div"); // 建立單一玩家資訊列
    row.className = "mp-player-row"; // 套用玩家列表樣式
    row.textContent = `${person.me ? "你" : person.name || "玩家"}　${person.done ? "完成" : `${Number(person.n) || 0} / 6 題`}`; // 以純文字顯示暱稱與伺服器進度
    multiplayerPlayers.elt.appendChild(row); // 將玩家資訊列加入面板
  }); // 結束玩家清單繪製
} // 結束多人玩家清單函式

function updateRemotePlayers(list) { // 依照老師伺服器的 players 事件建立並更新遠端角色
  if (!Array.isArray(list)) return; // 忽略格式不正確的玩家清單
  const activeIds = new Set(); // 收集本次清單中仍在線的遠端玩家編號
  let newPlayerJoined = false; // 記錄是否有新玩家需要交換外觀
  list.forEach((person) => { // 逐一處理共用伺服器回報的玩家
    if (!person || typeof person.id !== "string" || person.me || person.id === (MP && MP.me)) return; // 排除本機玩家與格式錯誤資料
    if (![person.x, person.z, person.r].every(Number.isFinite)) return; // 拒絕非有限座標或面向角度
    activeIds.add(person.id); // 標記遠端玩家仍在線
    let remote = remotePlayers.get(person.id); // 查找已建立的角色模型
    if (!remote) { // 新玩家第一次出現在此房間時建立角色
      const lookIndex = Number.isInteger(person.look) && person.look >= 0 ? person.look % lookColors.length : 0; // 將角色編號限制在本機支援的造型清單
      const model = makeChibi({ position: [person.x, 0.68, person.z], shirtColor: lookColors[lookIndex], hairColor: 0x40302a, backpack: true, backpackColor: 0xd8a24d, scale: 0.92, name: person.name }); // 依角色編號建立遠端低多邊形角色
      scene.add(model); // 將遠端角色加入浮島場景
      remote = { model, name: person.name || "玩家", targetX: person.x, targetZ: person.z, facing: person.r, progress: Number(person.n) || 0, done: Boolean(person.done), phase: Math.random() * Math.PI * 2 }; // 保存遠端角色插值與狀態資料
      remotePlayers.set(person.id, remote); // 依伺服器識別碼保存遠端角色
      const savedProfile = remoteAvatarProfiles.get(person.id); // 讀取可能先收到的玩家外觀資料
      if (savedProfile) applyRemoteAvatarProfile(person.id, savedProfile); // 套用遠端角色自訂配色
      if (!knownRemotePlayerIds.has(person.id)) newPlayerJoined = true; // 標記新玩家以交換外觀資訊
      knownRemotePlayerIds.add(person.id); // 記錄此玩家已加入目前房間
    } // 結束新遠端角色建立
    remote.name = person.name || remote.name; // 更新遠端暱稱
    remote.targetX = person.x; // 更新遠端角色目標水平位置
    remote.targetZ = person.z; // 更新遠端角色目標縱深位置
    remote.facing = person.r; // 更新遠端角色面向角度
    remote.progress = Number(person.n) || 0; // 更新伺服器公布的答對題數
    remote.done = Boolean(person.done); // 更新伺服器公布的完成狀態
  }); // 結束遠端玩家資料更新
  for (const [playerId, remote] of remotePlayers) { // 移除已離開房間的遠端角色
    if (activeIds.has(playerId)) continue; // 在線玩家保留角色模型
    scene.remove(remote.model); // 從場景移除離線玩家角色
    remote.model.traverse((part) => { // 釋放離線角色專屬的圖形資源
      if (part.geometry) part.geometry.dispose(); // 釋放角色幾何資料
      if (part.material) { // 檢查角色網格是否有材質
        if (Array.isArray(part.material)) part.material.forEach((entry) => entry.dispose()); // 釋放材質陣列
        else part.material.dispose(); // 釋放單一材質
      } // 結束材質資源釋放
    }); // 結束離線角色資源清理
    remotePlayers.delete(playerId); // 移除離線角色狀態
    remoteAvatarProfiles.delete(playerId); // 移除離線玩家的外觀資料
    knownRemotePlayerIds.delete(playerId); // 允許同識別碼重連時重新交換外觀
  } // 結束離線角色清理
  renderMultiplayerPlayers(list); // 更新多人面板中的同房玩家清單
  if (newPlayerJoined) sendLocalAvatarProfile(); // 新玩家加入時分享本機外觀供對方同步
} // 結束遠端玩家清單更新函式

function updateRemotePlayerAnimations(delta) { // 平滑更新遠端位置並依移動狀態播放步行動畫
  remotePlayers.forEach((remote) => { // 逐一更新房間內的遠端角色
    const model = remote.model; // 取得遠端角色模型
    const differenceX = remote.targetX - model.position.x; // 計算水平位置差
    const differenceZ = remote.targetZ - model.position.z; // 計算縱深位置差
    const moving = Math.hypot(differenceX, differenceZ) > 0.025; // 判斷遠端角色是否正在移動
    const smoothing = 1 - Math.exp(-14 * delta); // 依照影格時間計算平滑插值比例
    model.position.x += differenceX * smoothing; // 平滑追蹤遠端水平位置
    model.position.z += differenceZ * smoothing; // 平滑追蹤遠端縱深位置
    model.position.y = 0.68 + (moving ? Math.abs(Math.sin(remote.phase)) * 0.025 : 0); // 依照遠端步伐輕微上下起伏
    model.rotation.y = remote.facing; // 套用遠端玩家面向
    remote.phase += delta * 8; // 推進遠端步行動畫相位
    const walk = model.userData.walk; // 取得遠端角色的手腳關節
    const swing = moving ? Math.sin(remote.phase) * 0.42 : 0; // 計算遠端步行時的四肢擺動角度
    walk.arms[0].rotation.x = swing; // 擺動遠端左手臂
    walk.arms[1].rotation.x = -swing; // 反向擺動遠端右手臂
    walk.legs[0].rotation.x = -swing; // 反向擺動遠端左腿
    walk.legs[1].rotation.x = swing; // 擺動遠端右腿
  }); // 結束遠端角色動畫更新
} // 結束遠端角色動畫函式

function drawRemotePlayerNames(p) { // 在遠端角色頭頂顯示暱稱與答題進度
  remotePlayers.forEach((remote) => { // 逐一繪製可見的遠端玩家名稱
    const screen = new THREE.Vector3(remote.model.position.x, remote.model.position.y + 1.65, remote.model.position.z).project(camera); // 將遠端角色頭頂投影到畫面座標
    if (screen.z < -1 || screen.z > 1) return; // 略過攝影機視錐外的玩家
    const x = (screen.x + 1) * p.width / 2; // 換算名稱標籤的水平畫布座標
    const y = (1 - screen.y) * p.height / 2; // 換算名稱標籤的垂直畫布座標
    const text = `${remote.name} ${remote.done ? "✓" : `${remote.progress}/6`}`; // 組合遠端暱稱與伺服器答題進度
    p.push(); // 保存遠端名稱標籤繪圖樣式
    p.rectMode(p.CENTER); // 以中心點繪製名稱背景
    p.textAlign(p.CENTER, p.CENTER); // 將標籤文字置中
    p.textSize(11); // 設定遠端名稱字體大小
    const width = Math.max(58, p.textWidth(text) + 18); // 依照暱稱及進度計算標籤寬度
    p.noStroke(); // 關閉名稱標籤外框
    p.fill(249, 255, 255, 232); // 繪製半透明白色標籤背景
    p.rect(x, y, width, 22, 11); // 繪製圓角玩家名稱背景
    p.fill(remote.done ? "#32845a" : "#355b61"); // 已完成玩家使用綠色文字
    p.text(text, x, y); // 顯示遠端玩家暱稱與答題進度
    p.pop(); // 還原遠端名稱標籤繪圖樣式
  }); // 結束遠端玩家姓名繪製
} // 結束遠端名稱標籤函式

function connectMultiplayer() { // 使用老師提供的 MP 工具加入 GitHub Pages 預設房間
  if (!MP) { // 檢查老師多人連線工具是否成功載入
    if (multiplayerStatus) multiplayerStatus.elt.textContent = "無法載入老師的 mp.js"; // 明確顯示多人工具載入失敗
    return; // 缺少官方工具時不嘗試建立其他連線
  } // 結束多人工具檢查
  MP.connect(SERVER_URL, { name: playerName, look: playerLook, room: "" }); // 使用老師指定的多人 API 與共用房間
} // 結束多人連線函式

function createMultiplayerPanel(p) { // 建立連線狀態、房間玩家清單與多人聊天室
  multiplayerPanel = p.createDiv(); // 建立多人遊戲控制面板
  multiplayerPanel.parent(mount); // 將多人面板放入場景容器
  multiplayerPanel.addClass("multiplayer-panel"); // 套用多人介面樣式
  const heading = p.createP("多人連線"); // 建立多人面板標題
  heading.parent(multiplayerPanel); // 將標題放入多人面板
  heading.addClass("mp-heading"); // 套用多人標題樣式
  multiplayerStatus = p.createP(MP ? "尚未加入房間" : "無法載入老師的 mp.js"); // 建立多人連線狀態文字
  multiplayerStatus.parent(multiplayerPanel); // 將連線狀態放入面板
  multiplayerStatus.addClass("mp-status"); // 套用連線狀態樣式
  multiplayerPlayers = p.createDiv(); // 建立同房玩家清單容器
  multiplayerPlayers.parent(multiplayerPanel); // 將玩家清單放入多人面板
  multiplayerPlayers.addClass("mp-players"); // 套用玩家清單樣式
  multiplayerChatLog = p.createDiv(); // 建立聊天訊息區
  multiplayerChatLog.parent(multiplayerPanel); // 將聊天區放入多人面板
  multiplayerChatLog.addClass("mp-chat-log"); // 套用聊天室紀錄樣式
  multiplayerChatLog.attribute("role", "log"); // 提供聊天訊息的無障礙即時更新標記
  const chatRow = p.createDiv(); // 建立聊天室輸入列
  chatRow.parent(multiplayerPanel); // 將輸入列放入多人面板
  chatRow.addClass("mp-chat-row"); // 套用聊天室輸入排版
  multiplayerChatInput = p.createInput("", "text"); // 建立聊天文字輸入欄位
  multiplayerChatInput.parent(chatRow); // 將輸入欄位放入聊天室輸入列
  multiplayerChatInput.addClass("mp-chat-input"); // 套用聊天輸入欄位樣式
  multiplayerChatInput.attribute("maxlength", "200"); // 限制單則聊天訊息長度
  multiplayerChatInput.attribute("aria-label", "輸入聊天室訊息"); // 提供聊天輸入欄位的無障礙名稱
  const sendButton = p.createButton("送出"); // 建立聊天送出按鈕
  sendButton.parent(chatRow); // 將送出按鈕放入聊天室輸入列
  sendButton.addClass("mp-chat-send"); // 套用聊天送出按鈕樣式
  const sendChat = () => { // 封裝安全送出聊天訊息的操作
    const text = multiplayerChatInput.value().trim(); // 移除聊天訊息前後空白
    if (!text || !MP || !MP.joined) return; // 忽略空訊息或尚未加入房間時的送出操作
    MP.chat(text); // 使用老師提供的聊天 API 傳送訊息
    multiplayerChatInput.value(""); // 清空已送出的聊天輸入
  }; // 結束聊天送出操作
  sendButton.mousePressed(sendChat); // 點擊送出按鈕時傳送聊天訊息
  multiplayerChatInput.elt.addEventListener("keydown", (event) => { // 支援使用 Enter 鍵送出聊天訊息
    if (event.key === "Enter") { event.preventDefault(); sendChat(); } // 避免 Enter 觸發頁面預設行為並送出訊息
  }); // 結束 Enter 聊天處理
  multiplayerPanel.hide(); // 開始漫遊後才顯示多人面板
  if (!MP) return; // 多人函式庫未載入時保留狀態提示並停止註冊事件
  MP.on("status", (state, detail) => { multiplayerStatus.elt.textContent = detail || state; }); // 顯示官方多人連線工具回報的連線狀態
  MP.on("welcome", (info) => { // 收到伺服器入房確認時同步本機進度與外觀
    if (info && info.name) playerName = info.name; // 使用伺服器確認後的暱稱
    MP.progress(stamps.filter((stamp) => stamp.stamped).length, firstTryCorrectCount); // 將目前進度同步至老師伺服器
    sendLocalAvatarProfile(); // 將本機選擇的外觀分享給同房玩家
  }); // 結束入房確認處理
  MP.on("players", updateRemotePlayers); // 依官方 players 事件同步其他玩家位置與角色
  MP.on("chat", (message) => { // 接收老師伺服器轉送的聊天室訊息
    if (!message || typeof message.text !== "string") return; // 拒絕格式錯誤的聊天內容
    appendMultiplayerChat(message.name, message.text, Boolean(message.sys)); // 安全顯示玩家聊天或系統通知
  }); // 結束聊天室接收處理
  MP.onMessage("avatar-profile", (profile, from) => { // 接收同房玩家分享的自訂角色配色
    if (typeof from === "string" && from !== MP.me) applyRemoteAvatarProfile(from, profile); // 僅套用其他玩家傳來的外觀
  }); // 結束遠端角色外觀訊息處理
  MP.onMessage("stamp-answer", (result, from) => { // 接收同房玩家的答題完成通知
    if (!result || typeof result.stampName !== "string" || typeof result.correct !== "boolean" || from === MP.me) return; // 驗證自訂答題訊息並忽略自己送出的內容
    const remote = MP.players.get(from); // 取得答題玩家的伺服器暱稱
    const resultText = result.correct ? `答對了「${result.stampName}」` : `在「${result.stampName}」答錯了`; // 組合不含選項答案的多人活動通知
    appendMultiplayerChat("", `${remote ? remote.name : "同學"}${resultText}`, true); // 將答題動態以系統訊息顯示於聊天室
  }); // 結束遠端答題訊息處理
} // 結束多人介面建立函式

function stampLabelAt(p, x, y) { // 判斷滑鼠是否點在 p5.js 繪製的集章膠囊標籤
  return stamps.findIndex((stamp) => stamp.labelBounds && Math.abs(x - stamp.labelBounds.x) <= stamp.labelBounds.width / 2 && Math.abs(y - stamp.labelBounds.y) <= stamp.labelBounds.height / 2); // 回傳標籤所屬集章編號
} // 結束標籤滑鼠命中判斷函式

function handleGroundClick(event, p) { // 用 Raycaster 將滑鼠點擊換算成平台或橋面座標
  if (activeQuizStamp) return; // 作答期間不處理場景點擊
  const bounds = renderer.domElement.getBoundingClientRect(); // 取得 Three.js 畫布的螢幕範圍
  const localX = event.clientX - bounds.left; // 換算滑鼠在畫布中的水平位置
  const localY = event.clientY - bounds.top; // 換算滑鼠在畫布中的垂直位置
  const stampIndex = stampLabelAt(p, localX, localY); // 優先判斷點擊是否命中 p5 集章標籤
  if (stampIndex !== -1) { // 點到膠囊標籤時直接前往對應景點
    const stamp = stamps[stampIndex]; // 取得標籤對應的地點資料
    navigateTo(stamp.x, stamp.z, stamp.platformIndex); // 安排主角走到集章圓圈
    return; // 不再執行地面射線判斷
  } // 結束集章標籤點擊處理
  const normalized = new THREE.Vector2((localX / bounds.width) * 2 - 1, -(localY / bounds.height) * 2 + 1); // 將滑鼠座標換算成標準化裝置座標
  raycaster.setFromCamera(normalized, camera); // 從攝影機沿滑鼠方向發射 Raycaster
  const intersections = raycaster.intersectObjects(surfaceMeshes, false); // 只偵測註冊的平台與橋面
  if (intersections.length === 0) return; // 點到水面或場景外時不移動
  const hit = intersections[0]; // 取得距離攝影機最近的可行走地面
  if (!canOccupy(hit.point.x, hit.point.z)) return; // 點到樹木或建築碰撞範圍時不移動
  navigateTo(hit.point.x, hit.point.z, hit.object.userData.platformIndex ?? null, hit.object.userData.bridgeIndex ?? null); // 規劃通往點擊位置的跨島路徑
} // 結束滑鼠點地導航函式

function addWater() { // 建立覆蓋場景下方的淡藍色波紋水面
  const geometry = new THREE.PlaneGeometry(120, 120, 80, 80); // 建立足以包圍擴大後浮島群的細分水面
  geometry.rotateX(-Math.PI / 2); // 將平面轉為水平水面
  waterBaseHeights = Float32Array.from(geometry.attributes.position.array); // 保存每個水面頂點的初始座標
  const waterMaterial = new THREE.MeshStandardMaterial({ color: colors.water, roughness: 0.48, metalness: 0.04, flatShading: true }); // 建立霧面淡藍色水材質
  water = new THREE.Mesh(geometry, waterMaterial); // 建立水面網格
  water.position.y = -0.12; // 將水面置於浮島下方
  water.receiveShadow = true; // 讓水面承接浮島與樹木的陰影
  scene.add(water); // 將水面加入場景
} // 結束水面建造函式

function updateWater(time) { // 以低幅度波動呈現緩慢流動的海面
  const positions = water.geometry.attributes.position; // 取得水面頂點座標
  for (let index = 0; index < positions.count; index += 1) { // 更新每一個水面頂點
    const x = waterBaseHeights[index * 3]; // 讀取頂點的水平位置
    const z = waterBaseHeights[index * 3 + 1]; // 讀取頂點的縱深位置
    positions.array[index * 3 + 2] = waterBaseHeights[index * 3 + 2] + Math.sin(x * 0.24 + time * 0.7) * 0.035 + Math.cos(z * 0.2 - time * 0.55) * 0.028; // 計算平緩且交錯的水波高度
  } // 結束水面頂點更新
  positions.needsUpdate = true; // 通知 three.js 更新頂點緩衝資料
  water.geometry.computeVertexNormals(); // 重新計算法線以保持水波光照平滑
} // 結束水面動畫函式

function setNightMode(enabled) { // 在白天與夜晚之間切換場景氛圍
  nightMode = enabled; // 更新目前的日夜模式狀態
  scene.background.set(enabled ? 0x263e55 : 0xd7eff2); // 切換天空背景顏色
  scene.fog.color.set(enabled ? 0x263e55 : 0xd7eff2); // 同步切換遠景霧色
  scene.children.forEach((child) => { // 找出場景內所有路燈燈泡
    if (child.isGroup) child.traverse((part) => { // 遞迴檢查每座浮島中的物件
      if (part.material && part.material.emissive) part.material.emissiveIntensity = enabled ? 1.8 : 0.35; // 切換燈泡自發光強度
    }); // 結束浮島內物件檢查
  }); // 結束場景物件檢查
  sunLight.intensity = enabled ? 1.05 : 2.3; // 夜間降低日光強度
  scene.children.find((child) => child.isHemisphereLight).intensity = enabled ? 0.9 : 1.65; // 調整環境光以保留夜間細節
  water.material.color.set(enabled ? colors.nightWater : colors.water); // 將水面切換為白天或夜間配色
} // 結束日夜切換函式

function createCharacterSetup(p, hudPanel) { // 建立進入場景前的角色自訂表單
  const overlay = p.createDiv(); // 建立覆蓋場景的角色設定背景
  overlay.parent(mount); // 將設定背景放入全螢幕應用程式容器
  overlay.addClass("setup-overlay"); // 套用全螢幕半透明遮罩樣式
  overlay.attribute("role", "dialog"); // 將設定介面標示為對話視窗
  overlay.attribute("aria-modal", "true"); // 告知輔助工具設定介面為模態視窗
  overlay.attribute("aria-labelledby", "setup-title"); // 將視窗標題與對話視窗關聯
  const card = p.createDiv(); // 建立角色設定卡片
  card.parent(overlay); // 將設定卡片放入遮罩
  card.addClass("setup-card"); // 套用卡片外觀與排版樣式
  const title = p.createElement("h2", "打造你的漫遊角色"); // 建立角色設定標題
  title.parent(card); // 將標題放入設定卡片
  title.id("setup-title"); // 設定標題識別碼供無障礙介面關聯
  title.addClass("setup-title"); // 套用標題字體與間距
  const intro = p.createP("選擇姓名與造型，準備探索六座浮島。"); // 建立簡短的設定說明
  intro.parent(card); // 將說明文字放入設定卡片
  intro.addClass("setup-intro"); // 套用說明文字樣式
  const nameField = p.createDiv(); // 建立姓名欄位容器
  nameField.parent(card); // 將姓名欄位放入設定卡片
  nameField.addClass("setup-field"); // 套用欄位排版樣式
  const nameLabel = p.createP("角色姓名"); // 建立姓名輸入標籤
  nameLabel.parent(nameField); // 將姓名標籤放入欄位
  nameLabel.addClass("setup-label"); // 套用欄位標籤樣式
  const nameInput = p.createInput(playerName, "text"); // 建立可輸入角色姓名的文字欄位
  nameInput.parent(nameField); // 將姓名輸入欄位放入姓名容器
  nameInput.attribute("maxlength", "12"); // 配合全班伺服器的暱稱長度上限
  nameInput.attribute("aria-label", "角色姓名"); // 提供姓名欄位的無障礙名稱
  nameInput.attribute("autocomplete", "nickname"); // 提示瀏覽器此欄位用於暱稱
  nameInput.addClass("setup-input"); // 套用文字輸入欄位樣式
  const colorGrid = p.createDiv(); // 建立多種顏色選擇欄位容器
  colorGrid.parent(card); // 將顏色欄位容器放入設定卡片
  colorGrid.addClass("setup-color-grid"); // 套用雙欄顏色選擇排版
  const createColorField = (labelText, initialColor, accessibleName) => { // 建立帶有標籤的顏色挑選欄位
    const field = p.createDiv(); // 建立單一顏色欄位容器
    field.parent(colorGrid); // 將顏色欄位放入顏色網格
    field.addClass("setup-field"); // 套用欄位排版樣式
    const label = p.createP(labelText); // 建立顏色欄位標籤
    label.parent(field); // 將顏色標籤放入欄位
    label.addClass("setup-label"); // 套用欄位標籤樣式
    const picker = p.createColorPicker(initialColor); // 建立原生色彩挑選器
    picker.parent(field); // 將色彩挑選器放入欄位
    picker.attribute("aria-label", accessibleName); // 提供色彩挑選器的無障礙名稱
    picker.addClass("setup-color"); // 套用色彩挑選器樣式
    return picker; // 回傳色彩挑選器供角色建立時讀取
  }; // 結束色彩欄位建立函式
  const hairPicker = createColorField("髮色", "#40302a", "選擇角色髮色"); // 建立頭髮顏色挑選器
  const shirtPicker = createColorField("上衣顏色", "#e87557", "選擇角色上衣顏色"); // 建立上衣顏色挑選器
  const pantsPicker = createColorField("褲子顏色", "#435b71", "選擇角色褲子顏色"); // 建立褲子顏色挑選器
  const lookField = p.createDiv(); // 建立角色編號選擇欄位
  lookField.parent(card); // 將角色編號欄位放入設定卡片
  lookField.addClass("setup-field"); // 套用設定欄位排版
  const lookLabel = p.createP("多人角色編號"); // 建立多人角色編號欄位標籤
  lookLabel.parent(lookField); // 將角色編號標籤放入欄位
  lookLabel.addClass("setup-label"); // 套用欄位標籤樣式
  const lookSelect = p.createSelect(); // 建立可供多人識別的角色編號選單
  lookSelect.parent(lookField); // 將角色編號選單放入欄位
  lookSelect.addClass("setup-select"); // 套用選單樣式
  for (let look = 0; look < lookColors.length; look += 1) lookSelect.option(`角色 ${look + 1}`, String(look)); // 提供伺服器支援的六種角色編號
  lookSelect.value("0"); // 預設選擇第一種多人角色
  const accessoryRow = p.createDiv(); // 建立配件選項容器
  accessoryRow.parent(card); // 將配件選項放入設定卡片
  accessoryRow.addClass("setup-accessories"); // 套用配件選項排列樣式
  const helmetToggle = p.createCheckbox("戴安全帽", false); // 建立安全帽外觀切換選項
  helmetToggle.parent(accessoryRow); // 將安全帽選項放入配件容器
  helmetToggle.addClass("setup-toggle"); // 套用核取方塊樣式
  const backpackToggle = p.createCheckbox("背上背包", true); // 建立背包外觀切換選項
  backpackToggle.parent(accessoryRow); // 將背包選項放入配件容器
  backpackToggle.addClass("setup-toggle"); // 套用核取方塊樣式
  const startButton = p.createButton("開始漫遊"); // 建立套用角色外觀並進入場景的按鈕
  startButton.parent(card); // 將開始按鈕放入設定卡片
  startButton.addClass("setup-start"); // 套用主要按鈕樣式
  startButton.mousePressed(() => { // 按下開始按鈕時建立自訂角色
    const chosenName = nameInput.value().trim(); // 讀取並清除姓名欄位前後空白
    playerName = chosenName || "小旅人"; // 空白姓名時使用友善的預設暱稱
    playerLook = Number(lookSelect.value()); // 讀取要同步至伺服器的角色編號
    const position = player.position.toArray(); // 保留角色目前的初始位置
    const previousPlayer = player; // 暫存原本的預設角色
    scene.remove(previousPlayer); // 從場景移除預設角色模型
    previousPlayer.traverse((part) => { // 釋放預設角色專屬的圖形資源
      if (part.geometry) part.geometry.dispose(); // 釋放角色網格幾何資料
      if (part.material) { // 檢查角色物件是否擁有材質
        if (Array.isArray(part.material)) part.material.forEach((entry) => entry.dispose()); // 釋放材質陣列中的每種材質
        else part.material.dispose(); // 釋放單一材質
      } // 結束角色材質釋放
    }); // 結束預設角色資源清理
    player = makeChibi({ position, shirtColor: shirtPicker.value(), hairColor: hairPicker.value(), pantsColor: pantsPicker.value(), helmet: helmetToggle.checked(), backpack: backpackToggle.checked(), name: playerName, backpackColor: 0xd8a24d, scale: 0.92 }); // 依照玩家選擇建立全新角色
    scene.add(player); // 將自訂角色加入浮島場景
    localAvatarProfile = { shirtColor: colorValue(shirtPicker.value()), hairColor: colorValue(hairPicker.value()), pantsColor: colorValue(pantsPicker.value()) }; // 保存自訂配色供同房玩家同步
    sceneStarted = true; // 開放角色移動與遊戲互動
    currentDescription = `歡迎你，${playerName}！點擊地點標籤或使用方向鍵開始漫遊。`; // 顯示角色姓名與操作提示
    nameInput.elt.blur(); // 移除姓名輸入欄位的鍵盤焦點
    startButton.elt.blur(); // 移除開始按鈕焦點以便方向鍵立即控制角色
    overlay.hide(); // 關閉進場設定畫面
    hudPanel.show(); // 顯示場景縮放與方向控制面板
    multiplayerPanel.show(); // 顯示房間玩家清單與多人聊天室
    connectMultiplayer(); // 使用老師共用伺服器加入房間
    renderer.domElement.focus(); // 將鍵盤焦點交給可操作場景畫布
  }); // 結束開始漫遊按鈕事件
  hudPanel.hide(); // 進入場景前先隱藏遊戲中的控制面板
} // 結束角色進場設定介面

function createInterface(p) { // 使用 p5.js 建立場景資訊與操作面板
  const canvas = p.createCanvas(p.windowWidth, p.windowHeight); // 建立覆蓋場景的透明資訊畫布
  canvas.parent(mount); // 將 p5 畫布放進應用程式容器
  canvas.addClass("p5Canvas"); // 套用不阻擋 3D 場景的畫布樣式
  p.clear(); // 清除畫布背景以顯示下方 3D 場景
  const panel = p.createDiv(); // 建立浮動操作面板
  panel.parent(mount); // 將控制面板放進應用程式容器
  panel.addClass("hud-panel"); // 套用玻璃質感操作面板樣式
  const heading = p.createP("場景控制"); // 建立控制面板標題
  heading.parent(panel); // 將標題放入控制面板
  heading.addClass("hud-label"); // 套用小標題樣式
  const zoomRow = p.createDiv(); // 建立縮放控制列
  zoomRow.parent(panel); // 將縮放控制列放入面板
  zoomRow.addClass("hud-row"); // 套用控制列排版
  const zoomLabel = p.createSpan("視野縮放"); // 建立縮放滑桿文字標籤
  zoomLabel.parent(zoomRow); // 將縮放標籤放入控制列
  const zoomSlider = p.createSlider(75, 125, 100, 1); // 建立 75% 至 125% 的縮放滑桿
  zoomSlider.parent(zoomRow); // 將縮放滑桿放入控制列
  zoomSlider.addClass("hud-slider"); // 套用縮放滑桿樣式
  zoomSlider.attribute("aria-label", "調整場景縮放"); // 提供縮放滑桿的無障礙名稱
  zoomSlider.input(() => { // 當縮放滑桿改變時更新攝影機
    zoomLevel = Number(zoomSlider.value()) / 100; // 將百分比換算為攝影機縮放倍率
    camera.zoom = zoomLevel; // 套用最新的場景縮放倍率
    camera.updateProjectionMatrix(); // 更新正交攝影機投影矩陣
  }); // 結束縮放滑桿事件
  const turnRow = p.createDiv(); // 建立場景旋轉控制列
  turnRow.parent(panel); // 將旋轉控制列放入面板
  turnRow.addClass("hud-row"); // 套用控制列排版
  const turnLabel = p.createSpan("場景方向"); // 建立旋轉控制文字標籤
  turnLabel.parent(turnRow); // 將旋轉標籤放入控制列
  const turnActions = p.createDiv(); // 建立左右旋轉按鈕容器
  turnActions.parent(turnRow); // 將按鈕容器放入控制列
  turnActions.addClass("hud-actions"); // 套用按鈕間距樣式
  const leftButton = p.createButton("↶"); // 建立向左旋轉按鈕
  leftButton.parent(turnActions); // 將向左按鈕放入按鈕容器
  leftButton.addClass("hud-button"); // 套用一般按鈕樣式
  leftButton.attribute("aria-label", "向左旋轉場景"); // 提供左旋按鈕的無障礙名稱
  leftButton.mousePressed(() => rotateScene(-0.2)); // 點擊時向左旋轉場景
  const rightButton = p.createButton("↷"); // 建立向右旋轉按鈕
  rightButton.parent(turnActions); // 將向右按鈕放入按鈕容器
  rightButton.addClass("hud-button"); // 套用一般按鈕樣式
  rightButton.attribute("aria-label", "向右旋轉場景"); // 提供右旋按鈕的無障礙名稱
  rightButton.mousePressed(() => rotateScene(0.2)); // 點擊時向右旋轉場景
  const modeButton = p.createButton("切換夜景"); // 建立白天夜景切換按鈕
  modeButton.parent(panel); // 將日夜切換按鈕放入控制面板
  modeButton.addClass("hud-button"); // 套用一般按鈕樣式
  modeButton.addClass("primary"); // 強調日夜切換按鈕
  modeButton.mousePressed(() => { // 設定日夜模式切換互動
    setNightMode(!nightMode); // 切換目前的日夜模式
    modeButton.html(nightMode ? "切換日景" : "切換夜景"); // 更新按鈕上的下一步操作文字
  }); // 結束日夜切換事件
  const note = p.createP("漫遊公園、雙城、科技城、鄉村與市場。角色會沿著平台散步。"); // 建立六座島嶼主題與行人動畫說明
  note.parent(panel); // 將操作說明放入控制面板
  note.addClass("hud-note"); // 套用補充說明樣式
  quizPanel = p.createDiv(); // 建立數學選擇題卡片
  quizPanel.parent(mount); // 將題目卡片放入場景容器
  quizPanel.addClass("quiz-panel"); // 套用題目卡片樣式
  quizPanel.attribute("role", "dialog"); // 標示題目卡片為對話框
  quizPanel.attribute("aria-label", "數學選擇題"); // 提供題目卡片的無障礙名稱
  quizPanel.hide(); // 尚未抵達集章點時隱藏題目
  createMultiplayerPanel(p); // 建立老師伺服器連線狀態、玩家清單與聊天室
  createCharacterSetup(p, panel); // 網頁開啟時先顯示角色姓名、顏色與配件設定
} // 結束 p5.js 操作介面建立函式

function applyPlayerMovement(deltaX, deltaZ) { // 分軸移動主角並沿障礙邊緣滑行
  const nextX = player.position.x + deltaX; // 計算水平軸的候選位置
  if (canOccupy(nextX, player.position.z)) player.position.x = nextX; // 水平碰撞時保留原座標以沿牆滑動
  const nextZ = player.position.z + deltaZ; // 計算縱深軸的候選位置
  if (canOccupy(player.position.x, nextZ)) player.position.z = nextZ; // 縱深碰撞時保留原座標以沿牆滑動
} // 結束分軸碰撞移動函式

function updatePlayer(delta) { // 讀取方向鍵並更新玩家角色或目的地行走
  if (!sceneStarted || activeQuizStamp) return; // 角色設定或答題期間暫停主角操作
  const horizontal = Number(pressedKeys.has("ArrowRight")) - Number(pressedKeys.has("ArrowLeft")); // 讀取左右方向鍵輸入
  const vertical = Number(pressedKeys.has("ArrowUp")) - Number(pressedKeys.has("ArrowDown")); // 讀取上下方向鍵輸入
  let directionX = 0; // 初始化角色的世界水平移動方向
  let directionZ = 0; // 初始化角色的世界縱深移動方向
  if (horizontal !== 0 || vertical !== 0) { // 將螢幕方向輸入換算成斜視攝影機的世界方向
    const rightX = Math.cos(orbitAngle); // 計算攝影機畫面向右的世界水平分量
    const rightZ = -Math.sin(orbitAngle); // 計算攝影機畫面向右的世界縱深分量
    const upX = -Math.sin(orbitAngle); // 計算攝影機畫面向上的世界水平分量
    const upZ = -Math.cos(orbitAngle); // 計算攝影機畫面向上的世界縱深分量
    directionX = rightX * horizontal + upX * vertical; // 合成方向鍵的世界水平移動方向
    directionZ = rightZ * horizontal + upZ * vertical; // 合成方向鍵的世界縱深移動方向
    const magnitude = Math.hypot(directionX, directionZ); // 計算合成移動方向長度
    directionX /= magnitude; // 正規化水平方向以避免斜向移動加速
    directionZ /= magnitude; // 正規化縱深方向以避免斜向移動加速
    playerRoute = []; // 方向鍵接手時取消目前的滑鼠自動導航
    playerRouteIndex = 0; // 重設自動導航節點
  } else if (playerRouteIndex < playerRoute.length) { // 沒有方向鍵輸入時沿著滑鼠路徑前進
    const waypoint = playerRoute[playerRouteIndex]; // 讀取目前的導航節點
    const dx = waypoint.x - player.position.x; // 計算前往導航節點的水平差距
    const dz = waypoint.z - player.position.z; // 計算前往導航節點的縱深差距
    const distance = Math.hypot(dx, dz); // 計算前往節點的直線距離
    if (distance < 0.14) playerRouteIndex += 1; // 抵達節點後切換至下一個路徑節點
    else { // 尚未抵達時保持朝向節點移動
      directionX = dx / distance; // 設定前往節點的水平方向
      directionZ = dz / distance; // 設定前往節點的縱深方向
    } // 結束導航節點距離判斷
  } // 結束方向鍵與自動導航選擇
  const moving = directionX !== 0 || directionZ !== 0; // 判斷主角本影格是否需要移動
  if (moving) { // 只有移動時才擺動主角四肢
    applyPlayerMovement(directionX * 2.45 * delta, directionZ * 2.45 * delta); // 以分軸碰撞方式移動並允許沿牆滑動
    player.rotation.y = Math.atan2(directionX, directionZ); // 讓角色面向實際行走方向
    playerWalkTime += delta * 8; // 推進正弦走路動畫的相位
  } // 結束主角位移更新
  const walk = player.userData.walk; // 取得主角肩部與髖部關節
  const swing = moving ? Math.sin(playerWalkTime) * 0.48 : 0; // 以正弦計算行走時的四肢角度
  walk.arms[0].rotation.x = swing; // 擺動主角左手臂
  walk.arms[1].rotation.x = -swing; // 反向擺動主角右手臂
  walk.legs[0].rotation.x = -swing; // 反向擺動主角左腿
  walk.legs[1].rotation.x = swing; // 擺動主角右腿
  player.position.y = walk.originY + (moving ? Math.abs(Math.sin(playerWalkTime * 2)) * 0.025 : 0); // 讓主角依照步伐輕微上下起伏
  if (playerRouteIndex >= playerRoute.length) { // 當路徑終點抵達後停止自動移動
    playerRoute = []; // 清除已完成的路徑資料
    playerRouteIndex = 0; // 重設路徑節點索引
  } // 結束自動導航完成檢查
} // 結束玩家方向鍵與自動導航更新函式

function drawStampLabels(p) { // 在集章圈上方繪製可點選的白色膠囊標籤
  p.push(); // 保存 p5.js 畫布樣式
  p.rectMode(p.CENTER); // 以標籤中心繪製圓角膠囊
  p.textAlign(p.CENTER, p.CENTER); // 將標籤文字置中
  p.textSize(12); // 設定標籤文字大小
  stamps.forEach((stamp) => { // 逐一計算六個景點標籤位置
    const screen = new THREE.Vector3(stamp.x, 3.05, stamp.z).project(camera); // 將集章地點上方位置投影到畫面
    if (screen.z < -1 || screen.z > 1) { // 排除攝影機視錐外的標籤
      stamp.labelBounds = null; // 清除不可見標籤的滑鼠命中範圍
      return; // 略過目前畫面外的地點
    } // 結束視錐範圍判斷
    const x = (screen.x + 1) * p.width / 2; // 換算標籤的畫布水平座標
    const y = (1 - screen.y) * p.height / 2; // 換算標籤的畫布垂直座標
    const text = `${String(stamp.index + 1).padStart(2, "0")}  ${stamp.name}`; // 組合集章編號與地點名稱
    const width = Math.max(92, p.textWidth(text) + 22); // 依照文字長度計算膠囊標籤寬度
    const height = 28; // 設定膠囊標籤高度
    stamp.labelBounds = { x, y, width, height }; // 保存標籤範圍供滑鼠點擊判斷
    p.stroke(stamp.stamped ? "#48a978" : "#ffa34f"); // 以綠色或橘色描繪標籤外框
    p.strokeWeight(2); // 加粗標籤外框方便辨識
    p.fill(255, 246); // 以半透明白色填滿膠囊標籤
    p.rect(x, y, width, height, height / 2); // 繪製白色圓角膠囊標籤
    p.noStroke(); // 關閉文字填色前的外框
    p.fill(stamp.stamped ? "#32845a" : "#405e64"); // 依照集章狀態設定標籤文字顏色
    p.text(text, x, y + 0.5); // 繪製集章編號與地點名稱
  }); // 結束六個膠囊標籤繪製
  p.pop(); // 還原 p5.js 畫布樣式
} // 結束集章標籤繪製函式

function drawPlayerName(p) { // 在自訂角色頭頂顯示玩家選擇的姓名
  if (!sceneStarted || !playerName) return; // 尚未開始漫遊時不繪製角色姓名
  const screen = new THREE.Vector3(player.position.x, player.position.y + 1.65, player.position.z).project(camera); // 將角色頭頂位置投影到畫面座標
  if (screen.z < -1 || screen.z > 1) return; // 角色在攝影機視錐外時略過姓名標籤
  const x = (screen.x + 1) * p.width / 2; // 換算姓名標籤的水平畫布座標
  const y = (1 - screen.y) * p.height / 2; // 換算姓名標籤的垂直畫布座標
  p.push(); // 保存姓名標籤的繪圖樣式
  p.rectMode(p.CENTER); // 以標籤中心繪製圓角背景
  p.textAlign(p.CENTER, p.CENTER); // 將角色姓名置中
  p.textSize(11); // 設定姓名文字大小
  const width = Math.max(48, p.textWidth(playerName) + 18); // 依姓名字數設定標籤寬度
  const overlapsStampLabel = stamps.some((stamp) => stamp.labelBounds && Math.abs(x - stamp.labelBounds.x) < (width + stamp.labelBounds.width) / 2 && Math.abs(y - stamp.labelBounds.y) < (22 + stamp.labelBounds.height) / 2); // 檢查姓名標籤是否會遮住地點標籤
  if (overlapsStampLabel) { // 避免角色姓名覆蓋在集章標籤上
    p.pop(); // 還原姓名標籤的繪圖樣式
    return; // 略過重疊的姓名標籤並保留地點標籤可讀性
  } // 結束標籤重疊檢查
  p.noStroke(); // 關閉姓名背景外框
  p.fill(255, 246); // 繪製半透明白色姓名背景
  p.rect(x, y, width, 22, 11); // 繪製圓角姓名標籤
  p.fill("#355b61"); // 設定姓名文字的深青色
  p.text(playerName, x, y); // 顯示玩家自訂的角色姓名
  p.pop(); // 還原姓名標籤繪圖樣式
} // 結束角色姓名標籤繪製函式

function drawGameOverlay(p) { // 以 p5.js 繪製集章進度與地點說明
  p.clear(); // 清除畫布底色以保留 Three.js 場景可見
  p.push(); // 保存 p5.js 畫布樣式
  p.noStroke(); // 使用無外框資訊面板
  p.fill(249, 255, 255, 230); // 設定左上角進度面板底色
  p.rect(20, 20, 270, 82, 16); // 繪製左上角六題答題進度卡片
  p.fill(48, 77, 83); // 設定集章進度標題顏色
  p.textAlign(p.LEFT, p.CENTER); // 將進度文字靠左對齊
  p.textSize(14); // 設定集章進度標題大小
  const heading = sceneStarted ? `玩家：${playerName}` : "浮島漫遊・集章地圖"; // 進入場景後在進度面板顯示玩家姓名
  p.textSize(Math.min(14, 190 / heading.length)); // 依照姓名長度縮小標題以避免超出進度卡片
  p.text(heading, 36, 40); // 顯示集章地圖標題或玩家姓名
  const count = stamps.filter((stamp) => stamp.stamped).length; // 計算已完成印章數量
  p.textSize(12); // 設定集章數量文字大小
  p.fill(92, 123, 128); // 設定集章數量文字顏色
  p.text(`答對 ${count} / ${stamps.length} 題`, 36, 70); // 顯示左上角答題進度
  for (let index = 0; index < stamps.length; index += 1) { // 顯示六個地點的勾選進度
    p.fill(stamps[index].stamped ? "#32845a" : "#a8b9b8"); // 依照答題狀態設定勾選進度顏色
    p.text(stamps[index].stamped ? "✓" : "○", 168 + index * 19, 70); // 顯示每個集章點的勾選進度
  } // 結束印章進度圓點繪製
  p.fill(249, 255, 255, 230); // 設定左下角景點介紹面板底色
  p.rect(20, p.height - 98, 340, 76, 15); // 繪製目前景點說明面板
  p.textAlign(p.LEFT, p.TOP); // 將景點說明文字靠左排列
  p.fill(55, 85, 91); // 設定地點說明文字顏色
  p.textSize(13); // 設定地點說明文字大小
  p.text(currentDescription, 36, p.height - 82, 310, 48); // 在左下方顯示集章地點介紹
  if (answerFeedback && p.millis() < answerFeedbackUntil && !completed) { // 作答後短暫顯示勾叉回饋
    p.textAlign(p.CENTER, p.CENTER); // 將作答回饋置中
    p.textSize(52); // 加大勾叉符號方便辨識
    p.fill(answerFeedback === "✓" ? "#32845a" : "#d45454"); // 依照答題結果設定勾叉顏色
    p.text(answerFeedback, p.width / 2, p.height / 2); // 顯示正確或錯誤圖示
  } // 結束作答回饋顯示
  if (completed) { // 六個地點全部答對時顯示完成訊息
    p.rectMode(p.CENTER); // 以畫面中央繪製完成訊息卡片
    p.fill(255, 255, 255, 240); // 設定完成卡片白色底
    p.rect(p.width / 2, p.height / 2, 350, 88, 22); // 繪製中央完成訊息膠囊卡片
    p.textAlign(p.CENTER, p.CENTER); // 將完成訊息文字置中
    p.textSize(21); // 加大完成訊息字體
    p.fill(49, 133, 91); // 使用深綠色強調完成狀態
    p.text("挑戰完成！六道數學題全數答對", p.width / 2, p.height / 2); // 顯示全部題目答對訊息
  } // 結束集章完成訊息顯示
  p.pop(); // 還原 p5.js 畫布樣式
  drawStampLabels(p); // 在場景中繪製可點選的地點標籤
  drawPlayerName(p); // 在自訂角色頭頂顯示角色姓名
  drawRemotePlayerNames(p); // 在遠端玩家頭頂顯示暱稱與伺服器答題進度
} // 結束集章資訊覆蓋層繪製函式

function updateCamera(delta = 1) { // 以平滑插值跟隨主角並保持正交斜俯視
  const radius = 38; // 設定攝影機觀察加大後場景的距離
  const focus = player ? player.position : new THREE.Vector3(0, 0, 1.75); // 將攝影機焦點設為主角或初始場景中心
  const targetX = focus.x * 0.35; // 在主角位置與全地圖中心之間保留瀏覽空間
  const targetZ = 1.6 + (focus.z - 1.6) * 0.35; // 平衡追蹤主角與顯示所有浮島的縱深位置
  const desiredTarget = new THREE.Vector3(targetX, 0.78, targetZ); // 將攝影機注視點設定在平滑追蹤位置
  const cameraOffset = new THREE.Vector3(Math.sin(orbitAngle) * radius, 26, Math.cos(orbitAngle) * radius); // 計算右上方斜俯視攝影機偏移
  const desiredPosition = desiredTarget.clone().add(cameraOffset); // 計算攝影機跟隨主角後的目標位置
  if (!cameraTarget || delta >= 1) { // 初始化攝影機或處理使用者手動旋轉
    cameraTarget = desiredTarget.clone(); // 立即更新攝影機注視位置
    camera.position.copy(desiredPosition); // 將攝影機放到計算後的位置
  } else { // 主角移動時用時間平滑插值跟隨
    const follow = 1 - Math.exp(-5.5 * delta); // 依照影格時間計算穩定的跟隨比例
    cameraTarget.lerp(desiredTarget, follow); // 平滑移動攝影機注視點
    camera.position.lerp(desiredPosition, follow); // 平滑移動攝影機位置
  } // 結束攝影機插值更新
  camera.lookAt(cameraTarget); // 將攝影機持續對準平滑後的注視位置
  camera.zoom = zoomLevel; // 套用使用者選擇的縮放倍率
  camera.updateProjectionMatrix(); // 更新正交攝影機投影矩陣
} // 結束攝影機更新函式

function rotateScene(amount) { // 旋轉整體視角並保持俯視角度
  orbitAngle += amount; // 累加視角旋轉角度
} // 結束視角旋轉函式

function resizeScene(p) { // 配合視窗尺寸調整兩個畫布與攝影機視錐
  p.resizeCanvas(p.windowWidth, p.windowHeight); // 調整 p5.js 介面畫布尺寸
  renderer.setSize(p.windowWidth, p.windowHeight); // 調整 three.js 渲染畫布尺寸
  const aspect = p.windowWidth / p.windowHeight; // 計算目前視窗的長寬比例
  const width = 40; // 設定可容納六座加大浮島與集章標籤的正交視錐寬度
  camera.left = -width / 2; // 設定攝影機左側視錐邊界
  camera.right = width / 2; // 設定攝影機右側視錐邊界
  camera.top = width / aspect / 2; // 依照視窗比例設定攝影機上側邊界
  camera.bottom = -width / aspect / 2; // 依照視窗比例設定攝影機下側邊界
  camera.updateProjectionMatrix(); // 套用新的攝影機視錐尺寸
} // 結束視窗尺寸調整函式

function startScene(p) { // 初始化 three.js 場景與 p5.js 操作
  scene = new THREE.Scene(); // 建立 3D 場景
  scene.background = new THREE.Color(0xd7eff2); // 設定清淡的藍綠色天空
  scene.fog = new THREE.Fog(0xd7eff2, 48, 96); // 以柔和霧氣淡化擴大後場景的遠處水面
  camera = new THREE.OrthographicCamera(-20, 20, 14, -14, 0.1, 140); // 建立正交攝影機以斜俯視六座方形平台
  const aspect = window.innerWidth / window.innerHeight; // 取得初始視窗的長寬比例
  camera.top = 20 / aspect; // 按照初始視窗比例設定攝影機上側範圍
  camera.bottom = -20 / aspect; // 按照初始視窗比例設定攝影機下側範圍
  updateCamera(); // 將攝影機移至右上方俯視角度
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }); // 建立啟用抗鋸齒的 WebGL 渲染器
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // 限制高解析螢幕的像素比以維持效能
  renderer.setSize(window.innerWidth, window.innerHeight); // 將 three.js 畫布填滿視窗
  renderer.shadowMap.enabled = true; // 啟用陰影貼圖
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; // 使用柔和邊緣陰影
  renderer.outputColorSpace = THREE.SRGBColorSpace; // 使用正確的螢幕色彩空間
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // 套用柔和電影感色調映射
  renderer.toneMappingExposure = 1.05; // 微調場景整體曝光
  renderer.domElement.className = "three-canvas"; // 標記 Three.js 畫布供樣式控制
  renderer.domElement.tabIndex = 0; // 讓場景畫布可取得鍵盤焦點
  renderer.domElement.setAttribute("aria-label", "浮島漫遊場景，開始後可使用方向鍵移動"); // 提供場景畫布的無障礙操作提示
  mount.prepend(renderer.domElement); // 將 3D 畫布置於 p5 介面畫布下方
  const hemisphere = new THREE.HemisphereLight(0xf4fbff, 0x6a7462, 1.65); // 加入柔和天空與地面環境光
  scene.add(hemisphere); // 將環境光加入場景
  sunLight = new THREE.DirectionalLight(0xfff3d9, 2.3); // 建立帶有暖色的方向光
  sunLight.position.set(-10, 20, 12); // 從左上方照亮浮島與設施
  sunLight.castShadow = true; // 啟用主光源投射陰影
  sunLight.shadow.mapSize.set(2048, 2048); // 提高陰影貼圖解析度
  sunLight.shadow.camera.left = -34; // 設定涵蓋六座浮島的陰影攝影機左側範圍
  sunLight.shadow.camera.right = 34; // 設定涵蓋六座浮島的陰影攝影機右側範圍
  sunLight.shadow.camera.top = 34; // 設定涵蓋六座浮島的陰影攝影機上側範圍
  sunLight.shadow.camera.bottom = -34; // 設定涵蓋六座浮島的陰影攝影機下側範圍
  sunLight.shadow.bias = -0.00025; // 減少浮島表面的陰影瑕疵
  sunLight.shadow.radius = 5; // 柔化方向光投射的陰影邊緣
  scene.add(sunLight); // 將方向光加入場景
  addWater(); // 建立淡藍色波動水面
  islands.forEach((island, index) => addPlatform(island, index)); // 建造六座不同主題的浮島
  for (let index = 0; index < 4; index += 1) addBridge(islands[index], islands[index + 1], index, index + 1); // 以黃色欄杆橋連接五座主線平台
  addBridge(islands[1], islands[5], 1, 5); // 從交通區中央街區另接黃色欄杆橋至第六座市場
  player = makeChibi({ position: [islands[0].x, 0.68, islands[0].z], shirtColor: 0xe87557, hairColor: 0x40302a, backpack: true, backpackColor: 0xd8a24d, scale: 0.92 }); // 建立從公園出發的玩家角色
  scene.add(player); // 將玩家角色加入場景
  createStamps(); // 在六座平台建立可收集的集章地點
  updateCamera(1); // 將初始攝影機跟隨目標設為玩家
  clock = new THREE.Clock(); // 啟動水面動畫計時器
  createInterface(p); // 建立 p5.js 文字資訊與操作元件
  const arrowKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]); // 定義可控制角色移動的方向鍵
  window.addEventListener("keydown", (event) => { // 以原生鍵盤事件追蹤方向鍵按住狀態
    const targetTag = event.target && event.target.tagName; // 取得鍵盤事件目標的 HTML 標籤
    if (!sceneStarted || !arrowKeys.has(event.key) || ["INPUT", "TEXTAREA", "SELECT"].includes(targetTag)) return; // 避免設定表單輸入時誤移動角色
    pressedKeys.add(event.key); // 記錄方向鍵目前保持按下
    event.preventDefault(); // 避免方向鍵捲動瀏覽器頁面
  }); // 結束方向鍵按下事件處理
  window.addEventListener("keyup", (event) => pressedKeys.delete(event.key)); // 方向鍵放開時清除按住狀態
  window.addEventListener("blur", () => pressedKeys.clear()); // 切換視窗時清除按鍵避免角色持續移動
  let pointerStart = null; // 保存滑鼠點擊或拖曳的初始資料
  renderer.domElement.addEventListener("pointerdown", (event) => { // 接收 Three.js 畫布上的拖曳起點
    const bounds = renderer.domElement.getBoundingClientRect(); // 取得畫布在瀏覽器中的位置
    const localX = event.clientX - bounds.left; // 換算指標在畫布中的水平位置
    const localY = event.clientY - bounds.top; // 換算指標在畫布中的垂直位置
    pointerStart = { downX: event.clientX, downY: event.clientY, lastX: event.clientX, labelIndex: stampLabelAt(p, localX, localY), dragging: false }; // 記錄起點與是否命中集章標籤
    renderer.domElement.setPointerCapture(event.pointerId); // 持續接收離開畫布範圍的拖曳事件
  }); // 結束指標按下事件
  renderer.domElement.addEventListener("pointermove", (event) => { // 接收場景畫布上的拖曳移動
    if (!pointerStart) return; // 忽略未按下指標時的移動
    if (Math.hypot(event.clientX - pointerStart.downX, event.clientY - pointerStart.downY) > 4) pointerStart.dragging = true; // 超過點擊容差時判定為拖曳
    if (pointerStart.dragging && pointerStart.labelIndex === -1) rotateScene((event.clientX - pointerStart.lastX) * 0.006); // 拖曳非標籤區域時旋轉場景
    pointerStart.lastX = event.clientX; // 更新下一次拖曳旋轉的起點
  }); // 結束場景拖曳事件
  renderer.domElement.addEventListener("pointerup", (event) => { // 接收場景點擊或拖曳結束
    if (!pointerStart) return; // 忽略未記錄起點的放開事件
    const click = pointerStart; // 保存本次點擊或拖曳狀態
    pointerStart = null; // 清除指標互動狀態
    if (activeQuizStamp) return; // 作答期間不允許點擊地圖移動
    if (!click.dragging && click.labelIndex !== -1) { // 點選膠囊標籤時導航至對應地點
      const stamp = stamps[click.labelIndex]; // 讀取被點選的集章地點
      navigateTo(stamp.x, stamp.z, stamp.platformIndex); // 安排主角前往該地點的橘色集章圈
    } else if (!click.dragging) handleGroundClick(event, p); // 一般點擊時以 Raycaster 尋找地面目標
  }); // 結束場景點擊事件
  renderer.domElement.addEventListener("pointercancel", () => { // 接收作業系統取消指標操作
    pointerStart = null; // 清除取消操作後的互動狀態
  }); // 結束指標取消事件
} // 結束場景初始化函式

new window.p5((p) => { // 以 p5.js instance 模式啟動互動介面
  p.setup = () => { // 設定 p5.js 初始化階段
    p.pixelDensity(1); // 限制介面畫布像素密度以維持效能
    startScene(p); // 初始化 Three.js 場景與 p5 操作面板
  }; // 結束 p5.js 初始化階段
  p.draw = () => { // 使用 p5.js 實例模式作為場景主迴圈
    const delta = Math.min(p.deltaTime / 1000, 0.05); // 限制影格時間避免切回分頁時角色瞬移
    const time = clock.getElapsedTime(); // 取得共用的水波與行人動畫時間
    updatePlayer(delta); // 以 p5.js 主迴圈更新方向鍵與自動導航
    if (sceneStarted && MP && MP.joined) MP.move(player.position.x, player.position.z, player.rotation.y); // 透過老師多人 API 節流同步本機角色位置
    updateRemotePlayerAnimations(delta); // 平滑更新其他玩家位置並播放步行動畫
    updateStampProgress(p); // 檢查主角是否走入未完成的集章圓圈
    updateWater(time); // 在 p5.js 主迴圈更新緩慢起伏的水面
    walkers.forEach((character) => animateWalk(character, time)); // 在 p5.js 主迴圈更新所有路人的步伐
    updateCamera(delta); // 讓正交攝影機平滑跟隨玩家角色
    renderer.render(scene, camera); // 由 p5.js 主迴圈驅動畫面中的 Three.js 場景
    drawGameOverlay(p); // 繪製集章進度、地點標籤與說明
  }; // 結束 p5.js 主繪製迴圈
  p.keyPressed = () => { // 接收方向鍵以避免瀏覽器預設捲動行為
    if ([p.LEFT_ARROW, p.RIGHT_ARROW, p.UP_ARROW, p.DOWN_ARROW].includes(p.keyCode)) return false; // 將方向鍵操作保留給遊戲角色
  }; // 結束方向鍵預設行為處理
  p.windowResized = () => { // 接收瀏覽器視窗尺寸變更
    if (renderer) resizeScene(p); // 僅在場景建立後才調整畫布尺寸
  }; // 結束 p5.js 視窗尺寸事件
}); // 結束 p5.js instance 建立

