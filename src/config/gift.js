/**
 * 专属圣诞礼物页配置
 * 后续想修改标题、祝福正文、烟花文字或默认配色，只需改这个文件并 push 即可自动更新线上页面。
 */
export const GIFT_PRESET = {
  enabled: true,
  pureGift: true,
  greeting: 'Merry Christmas',
  themeId: 'classicEmerald', // 可选：classicEmerald / pinkGold / auroraIce / violetNebula
  blessing: {
    to: 'TO: 朱馨怡',
    lines: [
      '圣诞快乐！',
      '但愿这个冬日，幸福与好运常伴，',
      '在无法预料的未来里，',
      '你平安常乐。',
      '祝眉目舒展，顺问冬安！',
    ],
    sender: '朱馨怡',
    fireworkText: '圣诞快乐！',
  },
  photos: [],
};
