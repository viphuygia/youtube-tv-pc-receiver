export interface KaraokeSongPreset {
  videoId: string;
  title: string;
  artist: string;
  category: 'tet' | 'bolero' | 'nhac-tre' | 'remix';
  durationLabel?: string;
}

export type BotPersonality = 'tao-quan' | 'mc-gala' | 'giam-khao' | 'quay-tet';

export interface ScoreBreakdown {
  pitch: number;      // Cao độ (0-100)
  rhythm: number;     // Nhịp điệu (0-100)
  expression: number; // Truyền cảm (0-100)
  hype: number;       // Độ cháy sân khấu (0-100)
}

export interface ScoreResult {
  singerName: string;
  coSingerName?: string;
  songTitle: string;
  videoId: string;
  totalScore: number;
  breakdown: ScoreBreakdown;
  rankTitle: string;
  rankTier: 'S' | 'A' | 'B' | 'C' | 'FUN';
  botComment: string;
  luckyLixi: string;
  timestamp: number;
}

export const BOT_PERSONALITIES: Record<BotPersonality, {
  id: BotPersonality;
  name: string;
  role: string;
  tagline: string;
  badge: string;
}> = {
  'tao-quan': {
    id: 'tao-quan',
    name: 'Táo Văn Nghệ',
    role: 'MC Hài Hước Táo Quân',
    tagline: 'Báo cáo Ngọc Hoàng, khịa cực duyên',
    badge: 'TÁO QUÂN'
  },
  'mc-gala': {
    id: 'mc-gala',
    name: 'MC Xuân An',
    role: 'MC Gala Đón Xuân',
    tagline: 'Trang trọng, ấm áp, lời chúc tròn đầy',
    badge: 'GALA XUÂN'
  },
  'giam-khao': {
    id: 'giam-khao',
    name: 'Nhạc Sĩ Khó Tính',
    role: 'Giám Khảo Chuyên Môn',
    tagline: 'Soi từng nốt cao độ, chấm điểm chuẩn xác',
    badge: 'GIÁM KHẢO'
  },
  'quay-tet': {
    id: 'quay-tet',
    name: 'DJ Lộc Phát',
    role: 'Hoạt Náo Quẩy Xuyên Tết',
    tagline: 'Lên nhạc là cháy, nâng ly chúc mừng',
    badge: 'QUẨY TẾT'
  }
};

export const TET_KARAOKE_CATALOG: KaraokeSongPreset[] = [
  // Nhạc Tết kinh điển
  { videoId: '7v_0y6i1W1o', title: 'Ngày Xuân Long Phụng Sum Vầy (Karaoke)', artist: 'Nhạc Xuân Kinh Điển', category: 'tet', durationLabel: '04:12' },
  { videoId: '3m3L3vJ4q4E', title: 'Chúc Tết Mọi Nhà (Karaoke)', artist: 'Hồ Ngọc Hà · Noo Phước Thịnh', category: 'tet', durationLabel: '03:58' },
  { videoId: 'kJQP7kiw5Fk', title: 'Tết Đong Đầy (Karaoke)', artist: 'Khoa · Kay Trần', category: 'tet', durationLabel: '03:45' },
  { videoId: 'yX6jA4X9q2A', title: 'Đi Để Trở Về (Karaoke)', artist: 'Soobin Hoàng Sơn', category: 'tet', durationLabel: '03:48' },
  { videoId: '8xg3vE8Ie_E', title: 'Xuân Đã Về (Karaoke)', artist: 'Minh Kỳ', category: 'tet', durationLabel: '04:05' },
  { videoId: '2Vv-BfVoq4g', title: 'Câu Chuyện Đầu Năm (Karaoke)', artist: 'Hoài An', category: 'tet', durationLabel: '04:30' },
  { videoId: 'JGwWNGJdvx8', title: 'Tết Này Con Sẽ Về (Karaoke)', artist: 'Bùi Công Nam', category: 'tet', durationLabel: '04:15' },
  { videoId: 'OPf0YbXqDm0', title: 'Chuyện Cũ Bỏ Qua (Karaoke)', artist: 'Bích Phương', category: 'tet', durationLabel: '03:40' },

  // Bolero & Trữ Tình Xuân
  { videoId: '4fndeDfaWCg', title: 'Đoản Xuân Ca (Karaoke Bolero)', artist: 'Thanh Sơn', category: 'bolero', durationLabel: '04:22' },
  { videoId: 'YQHsXMglC9A', title: 'Cánh Thiệp Đầu Xuân (Karaoke)', artist: 'Lê Dinh · Minh Kỳ', category: 'bolero', durationLabel: '04:45' },
  { videoId: 'fRh_vgS2dFE', title: 'Xuân Này Con Không Về (Karaoke)', artist: 'Trịnh Lâm Ngân', category: 'bolero', durationLabel: '05:10' },
  { videoId: '09R8_2nJtjg', title: 'Duyên Phận (Karaoke Tone Nữ/Nam)', artist: 'Thái Thịnh', category: 'bolero', durationLabel: '05:20' },
  { videoId: 'RgKAFK5djSk', title: 'Sầu Tím Thiệp Hồng (Karaoke Song Ca)', artist: 'Minh Kỳ · Hoài Linh', category: 'bolero', durationLabel: '04:55' },
  { videoId: 'CevxZvSJLk8', title: 'Vùng Lá Me Bay (Karaoke)', artist: 'Anh Việt Thanh', category: 'bolero', durationLabel: '04:40' },

  // Nhạc Trẻ & Ballad Dễ Hát
  { videoId: 'hT_nvWreIhg', title: 'Cắt Đôi Nỗi Sầu (Karaoke)', artist: 'Tăng Duy Tân', category: 'nhac-tre', durationLabel: '03:18' },
  { videoId: '60ItHLz5WEA', title: 'Bên Trên Tầng Lầu (Karaoke)', artist: 'Tăng Duy Tân', category: 'nhac-tre', durationLabel: '03:15' },
  { videoId: 'uelHwf8o7_U', title: 'Nơi Này Có Anh (Karaoke)', artist: 'Sơn Tùng M-TP', category: 'nhac-tre', durationLabel: '04:20' },
  { videoId: 'pRpeEdMmmQ0', title: 'Bật Tình Yêu Lên (Karaoke Song Ca)', artist: 'Tăng Duy Tân · Hòa Minzy', category: 'nhac-tre', durationLabel: '03:35' },
  { videoId: 'SlPhMPnQ58k', title: 'Ánh Sao Và Bầu Trời (Karaoke)', artist: 'T.R.I', category: 'nhac-tre', durationLabel: '04:21' },
  { videoId: 'nfWlot6h_JM', title: 'See Tình (Karaoke)', artist: 'Hoàng Thùy Linh', category: 'nhac-tre', durationLabel: '03:10' },

  // Remix Quẩy Tết
  { videoId: 'e-ORhEE9VVg', title: 'Liên Khúc Nhạc Xuân Remix (Karaoke)', artist: 'Nonstop Tết 2027', category: 'remix', durationLabel: '06:30' },
  { videoId: 'lp-EO5I60KA', title: 'Tết Bình An Remix (Karaoke)', artist: 'Hana Cẩm Tiên', category: 'remix', durationLabel: '04:05' },
  { videoId: 'fJ9rUzIMcZQ', title: 'Năm Qua Đã Làm Gì Remix (Karaoke)', artist: 'Noo Phước Thịnh', category: 'remix', durationLabel: '03:50' },
  { videoId: 'LsoLEjrDogU', title: 'Đón Xuân Này Nhớ Xuân Xưa Remix (Karaoke)', artist: 'DJ Xuân', category: 'remix', durationLabel: '04:35' }
];

export const LUCKY_LIXI_FORTUNES = [
  'Quẻ Đại Cát: Năm mới tiền vào như nước, hát bài nào cũng 99 điểm!',
  'Quẻ Lộc Phát: Tháng Giêng có quý nhân lì xì dày cộp, công việc hanh thông!',
  'Quẻ Đào Hoa: Giọng hát ngọt như mía lùi, người thương nghe xong đổ cái rầm!',
  'Quẻ Bình An: Gia đạo êm ấm, sức khỏe dồi dào, cả năm cười tươi như hoa mai!',
  'Quẻ Thăng Tiến: Sếp khen, đồng nghiệp quý, thưởng Tết năm sau gấp đôi năm nay!',
  'Quẻ Tài Lộc: Trúng quả đậm đầu xuân, mua gì cũng lời, đầu tư đâu thắng đó!',
  'Quẻ Vui Vẻ: Hát không cần đúng tông nhưng vui là chính, cả nhà vỗ tay rần rần!',
  'Quẻ Phú Quý: Túi lúc nào cũng rủng rỉnh, đi đâu cũng gặp may mắn bất ngờ!'
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function formatSingerDisplay(singerName: string, coSingerName?: string): string {
  const main = (singerName || 'Ca sĩ giấu mặt').trim();
  const co = (coSingerName || '').trim();
  return co ? `${main} & ${co}` : main;
}

export function getIntroAnnouncement(
  personality: BotPersonality,
  singerName: string,
  songTitle: string,
  coSingerName?: string
): string {
  const who = formatSingerDisplay(singerName, coSingerName);
  const templates: Record<BotPersonality, string[]> = {
    'tao-quan': [
      `Bẩm Ngọc Hoàng, xin trân trọng giới thiệu ca sĩ ${who} bước lên sân khấu với tuyệt phẩm "${songTitle}"! Đề nghị cả nhà giữ chặt ly kẻo rung bàn!`,
      `Loa loa loa! ${who} đã giật được mic! Chuẩn bị thưởng thức "${songTitle}" phiên bản độc quyền Tết này nhé bà con!`
    ],
    'mc-gala': [
      `Xin nồng nhiệt chào đón ${who} đến với sân khấu Gala Xuân cùng ca khúc "${songTitle}". Chúc phần trình diễn thật thăng hoa!`,
      `Tiếp nối không khí rộn ràng ngày Tết, xin mời ${who} gửi tặng cả nhà giai điệu "${songTitle}". Một tràng pháo tay thật lớn nào!`
    ],
    'giam-khao': [
      `Thí sinh ${who}, bài thi "${songTitle}". Hội đồng giám khảo đã bật máy đo cao độ — hãy giữ hơi thật chắc và bắt đầu!`,
      `Xin mời ${who} thể hiện "${songTitle}". Tôi sẽ chấm rất kỹ từng nhịp phách và độ truyền cảm của bạn đấy!`
    ],
    'quay-tet': [
      `Lên nhạc anh em ơi! ${who} đã lên sàn với "${songTitle}"! Bắn pháo hoa và lì xì ủng hộ ngay nào!`,
      `Quẩy tới bến luôn! Đưa tay lên chào đón ${who} đốt cháy sân khấu cùng "${songTitle}"!`
    ]
  };
  return pick(templates[personality] || templates['tao-quan']);
}

export function getLiveHypeComment(
  personality: BotPersonality,
  singerName: string,
  trigger: 'combo' | 'crowd' | 'quiet' | 'praise' | 'roast'
): string {
  const who = singerName || 'Ca sĩ';
  if (trigger === 'combo') {
    const map: Record<BotPersonality, string[]> = {
      'tao-quan': [`Ối giồi ôi! ${who} đang vào cầu quá đỉnh, Ngọc Hoàng nghe cũng phải gật gù!`, `${who} hát mượt thế này chắc năm nay trúng đậm lì xì rồi!`],
      'mc-gala': [`Quá tuyệt vời! ${who} đang giữ nhịp và cao độ cực kỳ ổn định!`, `Giọng hát của ${who} thật sự chạm đến trái tim cả phòng!`],
      'giam-khao': [`Khá lắm ${who}! Cao độ chuẩn xác, lấy hơi rất có kỹ thuật!`, `Điểm nhịp điệu của ${who} đang tăng vọt, tiếp tục giữ phong độ!`],
      'quay-tet': [`CHÁY QUÁ ${who.toUpperCase()} ƠI! Combo lên nóc nhà rồi bà con ơi!`, `Đỉnh của chóp! Cả nhà bắn tim và pháo hoa cho ${who} đi nào!`]
    };
    return pick(map[personality]);
  }
  if (trigger === 'crowd') {
    const map: Record<BotPersonality, string[]> = {
      'tao-quan': [`Khán giả bắn pháo hoa rần rần thế kia là biết ${who} được lòng cả xóm rồi!`, `Mưa lì xì rơi đầy màn hình! ${who} nhớ chia hoa hồng cho Táo nhé!`],
      'mc-gala': [`Khán phòng đang ngập tràn pháo hoa và lời chúc dành cho ${who}!`, `Không khí Tết quá đỗi ấm áp và rộn ràng nhờ sự cổ vũ của mọi người!`],
      'giam-khao': [`Điểm độ cháy sân khấu vừa được cộng thêm nhờ hiệu ứng khán giả tuyệt vời!`, `Tương tác sân khấu của ${who} rất tốt, khuấy động được cả khán phòng!`],
      'quay-tet': [`Mưa pháo hoa! Mưa lì xì! Sân khấu hôm nay nổ tung rồi ${who} ơi!`, `Bùng nổ năng lượng! Cộng ngay điểm cháy cho ${who}!`]
    };
    return pick(map[personality]);
  }
  if (trigger === 'quiet') {
    const map: Record<BotPersonality, string[]> = {
      'tao-quan': [`Alo alo, ${who} ơi cầm mic lên hay đang tranh thủ ăn hạt dưa thế?`, `Hình như mic hơi ngại hay ${who} đang nhường nhạc dạo hát hộ vậy nè?`],
      'mc-gala': [`${who} ơi, tự tin cầm mic gần hơn một chút để cả nhà cùng nghe rõ giọng hát nhé!`, `Nhạc đang rất hay, mời ${who} tự tin hòa giọng cùng giai điệu xuân nào!`],
      'giam-khao': [`Chú ý! Hệ thống chưa thu được tín hiệu giọng hát của ${who}, hãy hát rõ hơn để không bị trừ điểm!`, `Mic đang hơi nhỏ, ${who} hãy đưa micro gần hơn nhé!`],
      'quay-tet': [`Ơ kìa ${who} ơi, mở volume giọng lên cho nóng sân khấu đi nào!`, `Hát to lên ${who} ơi, hàng xóm chưa nghe thấy kìa!`]
    };
    return pick(map[personality]);
  }
  if (trigger === 'roast') {
    const map: Record<BotPersonality, string[]> = {
      'tao-quan': [`Hát kiểu này gọi là "phá cách sáng tạo", nhạc đi đường nhạc mà ${who} đi đường ${who}!`, `Báo cáo thiên đình: ${who} hát nhiệt tình 100 điểm, còn đúng tông thì... để năm sau tính!`],
      'mc-gala': [`${who} đang mang đến một phiên bản phối khí rất... bất ngờ và đầy tiếng cười cho cả nhà!`, `Hát bằng cả đam mê là đáng quý nhất rồi, hoan hô tinh thần của ${who}!`],
      'giam-khao': [`Hmm, đoạn vừa rồi hơi chênh nửa cung nhé ${who}, nhưng tinh thần biểu diễn thì đáng khen!`, `Cần chú ý nhịp lấy hơi hơn một chút nha ${who}, cố lên ở điệp khúc!`],
      'quay-tet': [`Lệch tông tí mới vui ngày Tết! Cười lên bà con ơi, ${who} tấu hài đỉnh quá!`, `Không cần giống bản gốc, miễn cả nhà cười nghiêng ngả là thắng rồi ${who} ơi!`]
    };
    return pick(map[personality]);
  }
  // praise
  const map: Record<BotPersonality, string[]> = {
    'tao-quan': [`Nổi da gà luôn! ${who} hát thế này ca sĩ gốc nghe xong chắc cũng xin chữ ký!`, `Đỉnh cao nghệ thuật! Xứng đáng nhận ngay phong bao lì xì siêu to khổng lồ!`],
    'mc-gala': [`Một giọng hát quá ngọt ngào và giàu cảm xúc từ ${who}! Tuyệt vời!`, `Cả khán phòng đang lắng đọng theo từng câu hát của ${who}!`],
    'giam-khao': [`Quá xuất sắc! ${who} kiểm soát cao độ và nhả chữ cực kỳ chuyên nghiệp!`, `Tôi dành điểm 10 cho đoạn xử lý cảm xúc vừa rồi của ${who}!`],
    'quay-tet': [`QUÁ ĐỈNH ${who.toUpperCase()} ƠI! Vỗ tay rách loa đi mọi người ơi!`, `Giọng ca vàng là đây chứ đâu! Cháy hết mình luôn ${who}!`]
  };
  return pick(map[personality]);
}

export function getBotChatReply(personality: BotPersonality, guestName: string, text: string, currentSinger?: string): string {
  const clean = text.trim().toLowerCase();
  const who = guestName || 'Bạn';
  if (/lì xì|li xi|tiền|giàu/.test(clean)) {
    return `${who} ơi, chúc bạn năm mới lì xì đầy túi, tiền vào cửa trước, vàng vào cửa sau, đếm mỏi tay luôn nhé!`;
  }
  if (/chấm|điểm|diem/.test(clean)) {
    return currentSinger
      ? `${who} yên tâm, tôi đang soi cực kỹ từng nốt của ${currentSinger} — hát sung lên là có điểm 95+ ngay!`
      : `${who} cứ lên bài đi, hệ thống chấm điểm chuẩn từng nhịp phách đang sẵn sàng!`;
  }
  if (/chúc|tết|tet|xuân/.test(clean)) {
    return `Cảm ơn ${who}! Chúc cả gia đình năm mới An Khang Thịnh Vượng, Vạn Sự Như Ý, hát hay như ca sĩ!`;
  }
  const defaults: Record<BotPersonality, string[]> = {
    'tao-quan': [`${who} nói chí phải! Táo đã ghi vào sớ để lát tâu Ngọc Hoàng tăng thêm điểm nhé!`, `Nghe ${who} nhắn là thấy không khí Tết rộn ràng rồi!`],
    'mc-gala': [`Cảm ơn lời nhắn dễ thương từ ${who}! Chúc bạn một mùa xuân tràn đầy niềm vui!`, `MC Xuân An đã nhận được tín hiệu từ ${who}, cả nhà cùng vỗ tay nhé!`],
    'giam-khao': [`Ghi nhận ý kiến của khán giả ${who}! Hội đồng giám khảo luôn công tâm và vui vẻ ngày Tết.`, `Cảm ơn ${who} đã đồng hành cùng ban giám khảo!`],
    'quay-tet': [`Nhận kèo luôn ${who} ơi! Lên thêm bài nữa cho nóng phòng nào!`, `Quá chất ${who} ơi! Bấm bắn pháo hoa lên màn hình đi nào!`]
  };
  return pick(defaults[personality]);
}

export function buildScoreResult(params: {
  personality: BotPersonality;
  singerName: string;
  coSingerName?: string;
  songTitle: string;
  videoId: string;
  pitch: number;
  rhythm: number;
  expression: number;
  hype: number;
}): ScoreResult {
  const clamp = (n: number) => Math.max(55, Math.min(100, Math.round(n)));
  const pitch = clamp(params.pitch);
  const rhythm = clamp(params.rhythm);
  const expression = clamp(params.expression);
  const hype = clamp(params.hype);
  const totalScore = Math.max(58, Math.min(100, Math.round(pitch * 0.34 + rhythm * 0.28 + expression * 0.22 + hype * 0.16)));

  let rankTitle = 'Phá Mic Nhận Lì Xì';
  let rankTier: ScoreResult['rankTier'] = 'FUN';
  if (totalScore >= 95) {
    rankTitle = 'Thần Ca Đại Cát';
    rankTier = 'S';
  } else if (totalScore >= 88) {
    rankTitle = 'Giọng Ca Vàng Đầu Xuân';
    rankTier = 'A';
  } else if (totalScore >= 80) {
    rankTitle = 'Nghệ Sĩ Xóm Nổi';
    rankTier = 'B';
  } else if (totalScore >= 70) {
    rankTitle = 'Cây Hài Sân Khấu';
    rankTier = 'C';
  }

  const who = formatSingerDisplay(params.singerName, params.coSingerName);
  const luckyLixi = pick(LUCKY_LIXI_FORTUNES);

  let botComment = '';
  if (totalScore >= 92) {
    const comments: Record<BotPersonality, string[]> = {
      'tao-quan': [`Trời đất ơi ${who} đạt tận ${totalScore} điểm với "${params.songTitle}"! Hát thế này thiên đình phải phong làm Thần Ca Đầu Xuân ngay lập tức!`],
      'mc-gala': [`Xin chúc mừng ${who} với số điểm ấn tượng ${totalScore}/100 cho ca khúc "${params.songTitle}"! Một màn trình diễn thực sự thăng hoa và đầy cảm xúc!`],
      'giam-khao': [`${totalScore} điểm! ${who} kiểm soát cao độ (${pitch}) và nhịp điệu (${rhythm}) cực kỳ ấn tượng trong "${params.songTitle}". Xứng đáng quán quân tối nay!`],
      'quay-tet': [`NỔ TUNG BẢNG ĐIỂM! ${totalScore} ĐIỂM CHO ${who.toUpperCase()}! Đỉnh cao "${params.songTitle}", thưởng ngay phong bao lì xì lớn nhất nhà!`]
    };
    botComment = pick(comments[params.personality]);
  } else if (totalScore >= 80) {
    const comments: Record<BotPersonality, string[]> = {
      'tao-quan': [`Quá ổn áp! ${who} rinh ngay ${totalScore} điểm với "${params.songTitle}". Hát thêm bài nữa là lên ngôi quán quân Tết luôn!`],
      'mc-gala': [`Một phần thể hiện rất duyên dáng và ấm áp của ${who} với ${totalScore} điểm! Cảm ơn bạn đã mang sắc xuân đến cho mọi người!`],
      'giam-khao': [`${totalScore} điểm là kết quả rất tốt cho ${who}. Nhịp điệu vững, chỉ cần giữ hơi dài hơn chút ở nốt cao là chạm mốc 95+!`],
      'quay-tet': [`${totalScore} điểm cực cháy từ ${who}! Sân khấu nóng hừng hực rồi, nâng ly chúc mừng và mời bài tiếp theo!`]
    };
    botComment = pick(comments[params.personality]);
  } else {
    const comments: Record<BotPersonality, string[]> = {
      'tao-quan': [`${totalScore} điểm danh dự cho ${who}! Tuy cao độ hơi "du xuân lạc lối" nhẹ nhưng độ vui và nhiệt tình thì 1000 điểm không cần bàn!`],
      'mc-gala': [`${totalScore} điểm tràn ngập tiếng cười từ ${who}! Ngày Tết hát vui là chính, cả nhà dành tràng pháo tay thật lớn nào!`],
      'giam-khao': [`${totalScore} điểm cho tinh thần cống hiến của ${who}! Lần tới chọn bài đúng quãng giọng hơn là điểm sẽ vọt ngay nhé!`],
      'quay-tet': [`${totalScore} điểm nhưng độ giải trí vô cực! ${who} vừa mở màn tiếng cười cho cả nhà, nhận ngay quẻ lì xì lấy hên nào!`]
    };
    botComment = pick(comments[params.personality]);
  }

  return {
    singerName: params.singerName,
    coSingerName: params.coSingerName,
    songTitle: params.songTitle,
    videoId: params.videoId,
    totalScore,
    breakdown: { pitch, rhythm, expression, hype },
    rankTitle,
    rankTier,
    botComment,
    luckyLixi,
    timestamp: Date.now()
  };
}
