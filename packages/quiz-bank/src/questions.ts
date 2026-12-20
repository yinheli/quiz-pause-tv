import type { Question } from "./types";

export const QUESTIONS = [
  {
    id: "q35-1",
    tier: "3-5",
    level: "normal",
    prompt: "哪个是红色的圆形？",
    optionStyle: "icons",
    options: [
      {
        label: "红色圆形",
        icon: "circleRed",
        correct: true,
      },
      {
        label: "蓝色圆形",
        icon: "circleBlue",
        correct: false,
      },
      {
        label: "黄色正方形",
        icon: "squareYellow",
        correct: false,
      },
    ],
    explain: "红色的是这个圆圆的图形。",
  },
  {
    id: "q35-2",
    tier: "3-5",
    level: "normal",
    prompt: "数一数，有几个苹果？",
    visual: {
      type: "items",
      icon: "apple",
      count: 3,
    },
    optionStyle: "numeric",
    options: [
      {
        label: "2 个",
        correct: false,
      },
      {
        label: "3 个",
        correct: true,
      },
      {
        label: "4 个",
        correct: false,
      },
    ],
    explain: "一共有 3 个苹果。",
  },
  {
    id: "q35-3",
    tier: "3-5",
    level: "normal",
    prompt: "哪个动物有长鼻子？",
    optionStyle: "icons",
    options: [
      {
        label: "大象",
        icon: "elephant",
        correct: true,
      },
      {
        label: "小鱼",
        icon: "fish",
        correct: false,
      },
      {
        label: "小鸟",
        icon: "bird",
        correct: false,
      },
    ],
    explain: "大象有长长的鼻子。",
  },
  {
    id: "q35-4",
    tier: "3-5",
    level: "normal",
    prompt: "哪个动物在水里游？",
    optionStyle: "icons",
    options: [
      {
        label: "小鱼",
        icon: "fish",
        correct: true,
      },
      {
        label: "小鸟",
        icon: "bird",
        correct: false,
      },
      {
        label: "大象",
        icon: "elephant",
        correct: false,
      },
    ],
    explain: "小鱼生活在水里，会在水里游来游去。",
  },
  {
    id: "q35-5",
    tier: "3-5",
    level: "normal",
    prompt: "哪个是黄色的星星？",
    optionStyle: "icons",
    options: [
      {
        label: "黄色星星",
        icon: "starYellow",
        correct: true,
      },
      {
        label: "蓝色圆形",
        icon: "circleBlue",
        correct: false,
      },
      {
        label: "绿色三角形",
        icon: "triangleGreen",
        correct: false,
      },
    ],
    explain: "有五个尖尖角的黄色图形是星星。",
  },
  {
    id: "q35-6",
    tier: "3-5",
    level: "normal",
    prompt: "太阳和月亮，哪个在白天出现？",
    optionStyle: "icons",
    options: [
      {
        label: "太阳",
        icon: "sun",
        correct: true,
      },
      {
        label: "月亮",
        icon: "moon",
        correct: false,
      },
    ],
    explain: "白天太阳升起来，给我们光亮和温暖。",
  },
  {
    id: "e35-1",
    tier: "3-5",
    level: "easy",
    prompt: "哪一个是圆形？",
    optionStyle: "icons",
    options: [
      {
        label: "蓝色圆形",
        icon: "circleBlue",
        correct: true,
      },
      {
        label: "黄色正方形",
        icon: "squareYellow",
        correct: false,
      },
    ],
    explain: "这个圆圆的图形就是圆形。",
  },
  {
    id: "e35-2",
    tier: "3-5",
    level: "easy",
    prompt: "哪一个是一颗星星？",
    optionStyle: "icons",
    options: [
      {
        label: "黄色星星",
        icon: "starYellow",
        correct: true,
      },
      {
        label: "红色圆形",
        icon: "circleRed",
        correct: false,
      },
    ],
    explain: "有五个尖尖角的图形是星星。",
  },
  {
    id: "e35-3",
    tier: "3-5",
    level: "easy",
    prompt: "数一数，有几个气球？",
    visual: {
      type: "items",
      icon: "balloon",
      count: 2,
    },
    optionStyle: "numeric",
    options: [
      {
        label: "1 个",
        correct: false,
      },
      {
        label: "2 个",
        correct: true,
      },
    ],
    explain: "有 2 个气球。",
  },
  {
    id: "q68-1",
    tier: "6-8",
    level: "normal",
    prompt: "小兔有 3 根胡萝卜，妈妈又给了 2 根，一共有几根？",
    visual: {
      type: "groups",
      icon: "carrot",
      groups: [3, 2],
    },
    optionStyle: "text",
    options: [
      {
        label: "4 根",
        correct: false,
      },
      {
        label: "5 根",
        correct: true,
      },
      {
        label: "6 根",
        correct: false,
      },
    ],
    explain: "3 加 2 等于 5，一共有 5 根胡萝卜。",
  },
  {
    id: "q68-2",
    tier: "6-8",
    level: "normal",
    prompt: "早上，太阳从哪一边升起来？",
    optionStyle: "text",
    options: [
      {
        label: "东边",
        correct: true,
      },
      {
        label: "西边",
        correct: false,
      },
      {
        label: "北边",
        correct: false,
      },
    ],
    explain: "太阳从东边升起，从西边落下。",
  },
  {
    id: "q68-3",
    tier: "6-8",
    level: "normal",
    prompt: "看到电线掉在地上，应该怎么做？",
    optionStyle: "text",
    options: [
      {
        label: "离远一点，告诉大人",
        correct: true,
      },
      {
        label: "用手捡起来",
        correct: false,
      },
      {
        label: "踩上去看看",
        correct: false,
      },
    ],
    explain: "掉落的电线很危险，要离远一点，请大人来处理。",
  },
  {
    id: "q68-4",
    tier: "6-8",
    level: "normal",
    prompt: "5 + 5 等于多少？",
    visual: {
      type: "groups",
      icon: "starYellow",
      groups: [5, 5],
    },
    optionStyle: "text",
    options: [
      {
        label: "8",
        correct: false,
      },
      {
        label: "10",
        correct: true,
      },
      {
        label: "12",
        correct: false,
      },
    ],
    explain: "5 加 5 等于 10。",
  },
  {
    id: "q68-5",
    tier: "6-8",
    level: "normal",
    prompt: "哪个动物会飞？",
    optionStyle: "text",
    options: [
      {
        label: "小鸟",
        icon: "bird",
        correct: true,
      },
      {
        label: "小鱼",
        icon: "fish",
        correct: false,
      },
      {
        label: "大象",
        icon: "elephant",
        correct: false,
      },
    ],
    explain: "小鸟有翅膀，可以在天空中飞。",
  },
  {
    id: "e68-1",
    tier: "6-8",
    level: "easy",
    prompt: "有 2 个苹果，再拿来 1 个，一共有几个？",
    visual: {
      type: "groups",
      icon: "apple",
      groups: [2, 1],
    },
    optionStyle: "text",
    options: [
      {
        label: "2 个",
        correct: false,
      },
      {
        label: "3 个",
        correct: true,
      },
      {
        label: "4 个",
        correct: false,
      },
    ],
    explain: "2 加 1 等于 3。",
  },
  {
    id: "e68-2",
    tier: "6-8",
    level: "easy",
    prompt: "下雨的时候，出门要带什么？",
    optionStyle: "text",
    options: [
      {
        label: "雨伞",
        correct: true,
      },
      {
        label: "太阳镜",
        correct: false,
      },
      {
        label: "扇子",
        correct: false,
      },
    ],
    explain: "下雨时带上雨伞，可以不被淋湿。",
  },
  {
    id: "e68-3",
    tier: "6-8",
    level: "easy",
    prompt: "哪一个动物生活在水里？",
    optionStyle: "text",
    options: [
      {
        label: "小鱼",
        icon: "fish",
        correct: true,
      },
      {
        label: "小鸟",
        icon: "bird",
        correct: false,
      },
      {
        label: "大象",
        icon: "elephant",
        correct: false,
      },
    ],
    explain: "小鱼生活在水里。",
  },
  {
    id: "q910-1",
    tier: "9-10",
    level: "normal",
    prompt: "1 分钟有 60 秒，那么 2 分钟有多少秒？",
    optionStyle: "text",
    options: [
      {
        label: "90 秒",
        correct: false,
      },
      {
        label: "100 秒",
        correct: false,
      },
      {
        label: "120 秒",
        correct: true,
      },
      {
        label: "140 秒",
        correct: false,
      },
    ],
    explain: "2 个 60 秒相加，60 + 60 = 120 秒。",
  },
  {
    id: "q910-2",
    tier: "9-10",
    level: "normal",
    prompt: "小明 7:30 出门，走了 20 分钟到学校，他几点到？",
    optionStyle: "text",
    options: [
      {
        label: "7:40",
        correct: false,
      },
      {
        label: "7:50",
        correct: true,
      },
      {
        label: "8:00",
        correct: false,
      },
      {
        label: "8:10",
        correct: false,
      },
    ],
    explain: "7:30 再过 20 分钟是 7:50。",
  },
  {
    id: "q910-3",
    tier: "9-10",
    level: "normal",
    prompt: "网上认识的陌生人约你单独见面，正确的做法是？",
    optionStyle: "text",
    options: [
      {
        label: "告诉爸爸妈妈，不单独去",
        correct: true,
      },
      {
        label: "悄悄去见一面",
        correct: false,
      },
      {
        label: "把家庭地址告诉他",
        correct: false,
      },
      {
        label: "自己决定，不用告诉别人",
        correct: false,
      },
    ],
    explain: "网上认识的人身份不确定，不要单独见面，要先告诉爸爸妈妈。",
  },
  {
    id: "q910-4",
    tier: "9-10",
    level: "normal",
    prompt: "下面哪一个是 3 的 4 倍？",
    optionStyle: "text",
    options: [
      {
        label: "7",
        correct: false,
      },
      {
        label: "12",
        correct: true,
      },
      {
        label: "9",
        correct: false,
      },
      {
        label: "16",
        correct: false,
      },
    ],
    explain: "3 的 4 倍就是 3 × 4 = 12。",
  },
  {
    id: "q910-5",
    tier: "9-10",
    level: "normal",
    prompt: "发生火灾时，应该首先做什么？",
    optionStyle: "text",
    options: [
      {
        label: "离开现场，到安全的地方求助",
        correct: true,
      },
      {
        label: "躲进衣柜里",
        correct: false,
      },
      {
        label: "坐电梯下楼",
        correct: false,
      },
      {
        label: "先回房间拿玩具",
        correct: false,
      },
    ],
    explain: "发生火灾要先离开危险的地方，到安全处拨打 119 求助。",
  },
  {
    id: "e910-1",
    tier: "9-10",
    level: "easy",
    prompt: "半小时等于多少分钟？",
    optionStyle: "text",
    options: [
      {
        label: "15 分钟",
        correct: false,
      },
      {
        label: "30 分钟",
        correct: true,
      },
      {
        label: "60 分钟",
        correct: false,
      },
    ],
    explain: "1 小时是 60 分钟，半小时就是 30 分钟。",
  },
  {
    id: "e910-2",
    tier: "9-10",
    level: "easy",
    prompt: "红灯亮的时候，过马路应该怎么做？",
    optionStyle: "text",
    options: [
      {
        label: "停下来等绿灯",
        correct: true,
      },
      {
        label: "快点跑过去",
        correct: false,
      },
      {
        label: "慢慢走过去",
        correct: false,
      },
    ],
    explain: "红灯停、绿灯行，红灯时要停下来等待。",
  },
  {
    id: "e910-3",
    tier: "9-10",
    level: "easy",
    prompt: "8 + 7 等于多少？",
    optionStyle: "text",
    options: [
      {
        label: "14",
        correct: false,
      },
      {
        label: "15",
        correct: true,
      },
      {
        label: "16",
        correct: false,
      },
    ],
    explain: "8 加 7 等于 15。",
  },
] as const satisfies readonly Question[];
