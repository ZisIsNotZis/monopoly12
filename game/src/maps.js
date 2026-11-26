// 由 game/tools/gen_maps.py 从 docs/REQUIREMENT/content/maps.yaml 生成。不要手改。
// 源文件 37650B sha256 3a5168f24a36940cda180e68db82febc38707594e1fe820fef34f18d51bb55f1
// 只包含真实存在的字段；逐格坐标在规格里不存在（预置项全是 待绑定: true），
// 布局由 board.js 用这些字段 + 种子程序化生成。
export const MAP_SOURCE = { size: 37650, sha256: '3a5168f24a36940cda180e68db82febc38707594e1fe820fef34f18d51bb55f1' };
export const MAPS = [
  {
    "id": "old-flat",
    "slot": "map/T1/1",
    "tier": "T1",
    "name": "旧原",
    "cols": 7,
    "rows": 7,
    "anchor": [
      3,
      3
    ],
    "maxR": 6,
    "cuts": [],
    "bands": [
      "原点带"
    ],
    "bandCells": [
      49
    ],
    "presets": [
      {
        "kind": "road",
        "block": "笔直长街",
        "count": 4,
        "tier": "T1"
      },
      {
        "kind": "ground",
        "block": "街边无主空地",
        "count": 3,
        "tier": "T1"
      },
      {
        "kind": "site",
        "block": "街口土地庙",
        "count": 1,
        "tier": "T1"
      }
    ],
    "start": [
      0,
      3
    ],
    "facing": "东"
  },
  {
    "id": "high-terrace",
    "slot": "map/T2/1",
    "tier": "T2",
    "name": "高台",
    "cols": 8,
    "rows": 6,
    "anchor": [
      3,
      2
    ],
    "maxR": 7,
    "cuts": [],
    "bands": [
      "市镇带"
    ],
    "bandCells": [
      48
    ],
    "presets": [
      {
        "kind": "road",
        "block": "上台道",
        "count": 3,
        "tier": "T2"
      },
      {
        "kind": "ground",
        "block": "台口地基",
        "count": 2,
        "tier": "T2"
      },
      {
        "kind": "site",
        "block": "收费亭",
        "count": 1,
        "tier": "T1"
      },
      {
        "kind": "building",
        "block": "台边铺面",
        "count": 2,
        "tier": "T1"
      }
    ],
    "start": [
      3,
      1
    ],
    "facing": "南"
  },
  {
    "id": "broken-shoal",
    "slot": "map/T5/1",
    "tier": "T5",
    "name": "断滩",
    "cols": 9,
    "rows": 9,
    "anchor": [
      4,
      4
    ],
    "maxR": 8,
    "cuts": [
      4
    ],
    "bands": [
      "潮汐带",
      "边缘带"
    ],
    "bandCells": [
      25,
      56
    ],
    "presets": [
      {
        "kind": "road",
        "block": "开合过口",
        "count": 2,
        "tier": "T5"
      },
      {
        "kind": "ground",
        "block": "残契空地",
        "count": 3,
        "tier": "T4"
      },
      {
        "kind": "site",
        "block": "边陲补给点",
        "count": 1,
        "tier": "T3"
      },
      {
        "kind": "event",
        "block": "遗迹塌陷",
        "count": 1,
        "tier": "T4"
      }
    ],
    "start": [
      2,
      4
    ],
    "facing": "西"
  },
  {
    "id": "curling-lane",
    "slot": "map/T1/2",
    "tier": "T1",
    "name": "曲街",
    "cols": 8,
    "rows": 6,
    "anchor": [
      0,
      0
    ],
    "maxR": 12,
    "cuts": [],
    "bands": [
      "原点带"
    ],
    "bandCells": [
      48
    ],
    "presets": [
      {
        "kind": "road",
        "block": "巷面弯道",
        "count": 4,
        "tier": "T1"
      },
      {
        "kind": "ground",
        "block": "巷底空地",
        "count": 2,
        "tier": "T1"
      },
      {
        "kind": "site",
        "block": "街角茶棚",
        "count": 1,
        "tier": "T1"
      }
    ],
    "start": [
      0,
      0
    ],
    "facing": "东"
  },
  {
    "id": "flat-ford",
    "slot": "map/T1/3",
    "tier": "T1",
    "name": "平渡",
    "cols": 7,
    "rows": 5,
    "anchor": [
      3,
      2
    ],
    "maxR": 5,
    "cuts": [
      3
    ],
    "bands": [
      "原点带",
      "市镇带"
    ],
    "bandCells": [
      13,
      22
    ],
    "presets": [
      {
        "kind": "road",
        "block": "渡板",
        "count": 2,
        "tier": "T1"
      },
      {
        "kind": "ground",
        "block": "近岸滩地",
        "count": 3,
        "tier": "T1"
      },
      {
        "kind": "site",
        "block": "摆渡桩",
        "count": 1,
        "tier": "T1"
      }
    ],
    "start": [
      3,
      0
    ],
    "facing": "南"
  },
  {
    "id": "grid-town",
    "slot": "map/T2/2",
    "tier": "T2",
    "name": "平镇",
    "cols": 9,
    "rows": 7,
    "anchor": [
      4,
      3
    ],
    "maxR": 7,
    "cuts": [],
    "bands": [
      "市镇带"
    ],
    "bandCells": [
      63
    ],
    "presets": [
      {
        "kind": "road",
        "block": "主街",
        "count": 5,
        "tier": "T2"
      },
      {
        "kind": "ground",
        "block": "支路空地",
        "count": 2,
        "tier": "T1"
      },
      {
        "kind": "building",
        "block": "路口铺面",
        "count": 2,
        "tier": "T2"
      },
      {
        "kind": "site",
        "block": "街口茶棚",
        "count": 1,
        "tier": "T1"
      }
    ],
    "start": [
      4,
      0
    ],
    "facing": "东"
  },
  {
    "id": "bent-gate",
    "slot": "map/T2/3",
    "tier": "T2",
    "name": "曲关",
    "cols": 6,
    "rows": 8,
    "anchor": [
      0,
      4
    ],
    "maxR": 9,
    "cuts": [
      4
    ],
    "bands": [
      "市镇带",
      "机械带"
    ],
    "bandCells": [
      16,
      32
    ],
    "presets": [
      {
        "kind": "road",
        "block": "关门道",
        "count": 2,
        "tier": "T2"
      },
      {
        "kind": "ground",
        "block": "关前空地",
        "count": 2,
        "tier": "T1"
      },
      {
        "kind": "site",
        "block": "收费站",
        "count": 2,
        "tier": "T1"
      }
    ],
    "start": [
      0,
      4
    ],
    "facing": "东"
  },
  {
    "id": "gear-valley",
    "slot": "map/T3/1",
    "tier": "T3",
    "name": "曲谷",
    "cols": 10,
    "rows": 8,
    "anchor": [
      4,
      4
    ],
    "maxR": 9,
    "cuts": [
      5
    ],
    "bands": [
      "市镇带",
      "机械带"
    ],
    "bandCells": [
      40,
      40
    ],
    "presets": [
      {
        "kind": "road",
        "block": "齿道",
        "count": 2,
        "tier": "T3"
      },
      {
        "kind": "ground",
        "block": "齿间空地",
        "count": 3,
        "tier": "T2"
      },
      {
        "kind": "building",
        "block": "石壁铺面",
        "count": 2,
        "tier": "T2"
      }
    ],
    "start": [
      4,
      4
    ],
    "facing": "南"
  },
  {
    "id": "tide-bridge",
    "slot": "map/T3/2",
    "tier": "T3",
    "name": "高桥",
    "cols": 9,
    "rows": 9,
    "anchor": [
      4,
      4
    ],
    "maxR": 8,
    "cuts": [
      3
    ],
    "bands": [
      "潮汐带",
      "边缘带"
    ],
    "bandCells": [
      13,
      68
    ],
    "presets": [
      {
        "kind": "road",
        "block": "栈桥",
        "count": 3,
        "tier": "T3"
      },
      {
        "kind": "ground",
        "block": "潮间滩地",
        "count": 2,
        "tier": "T2"
      },
      {
        "kind": "site",
        "block": "桥头贴桩",
        "count": 1,
        "tier": "T2"
      },
      {
        "kind": "event",
        "block": "落潮",
        "count": 1,
        "tier": "T3"
      }
    ],
    "start": [
      4,
      4
    ],
    "facing": "北"
  },
  {
    "id": "rust-dock",
    "slot": "map/T3/3",
    "tier": "T3",
    "name": "旧坞",
    "cols": 8,
    "rows": 8,
    "anchor": [
      3,
      3
    ],
    "maxR": 8,
    "cuts": [
      4
    ],
    "bands": [
      "机械带",
      "潮汐带"
    ],
    "bandCells": [
      25,
      39
    ],
    "presets": [
      {
        "kind": "road",
        "block": "坞道",
        "count": 3,
        "tier": "T3"
      },
      {
        "kind": "ground",
        "block": "坞底空地",
        "count": 2,
        "tier": "T2"
      },
      {
        "kind": "building",
        "block": "坞棚",
        "count": 2,
        "tier": "T2"
      }
    ],
    "start": [
      3,
      3
    ],
    "facing": "西"
  },
  {
    "id": "cut-gate",
    "slot": "map/T4/1",
    "tier": "T4",
    "name": "断关",
    "cols": 11,
    "rows": 9,
    "anchor": [
      5,
      4
    ],
    "maxR": 9,
    "cuts": [
      6
    ],
    "bands": [
      "潮汐带",
      "边缘带"
    ],
    "bandCells": [
      59,
      40
    ],
    "presets": [
      {
        "kind": "road",
        "block": "过口板",
        "count": 2,
        "tier": "T4"
      },
      {
        "kind": "ground",
        "block": "断口空地",
        "count": 3,
        "tier": "T3"
      },
      {
        "kind": "site",
        "block": "补给棚",
        "count": 1,
        "tier": "T3"
      },
      {
        "kind": "event",
        "block": "塌方",
        "count": 1,
        "tier": "T4"
      }
    ],
    "start": [
      5,
      4
    ],
    "facing": "北"
  },
  {
    "id": "high-cave",
    "slot": "map/T4/2",
    "tier": "T4",
    "name": "高窟",
    "cols": 9,
    "rows": 7,
    "anchor": [
      4,
      3
    ],
    "maxR": 7,
    "cuts": [
      3
    ],
    "bands": [
      "机械带",
      "边缘带"
    ],
    "bandCells": [
      13,
      50
    ],
    "presets": [
      {
        "kind": "road",
        "block": "跳板",
        "count": 2,
        "tier": "T4"
      },
      {
        "kind": "ground",
        "block": "窟底空地",
        "count": 4,
        "tier": "T3"
      },
      {
        "kind": "site",
        "block": "窟口工棚",
        "count": 1,
        "tier": "T3"
      }
    ],
    "start": [
      4,
      3
    ],
    "facing": "东"
  },
  {
    "id": "south-shoal",
    "slot": "map/T4/3",
    "tier": "T4",
    "name": "南滩",
    "cols": 10,
    "rows": 10,
    "anchor": [
      0,
      0
    ],
    "maxR": 18,
    "cuts": [
      8
    ],
    "bands": [
      "市镇带",
      "潮汐带"
    ],
    "bandCells": [
      36,
      64
    ],
    "presets": [
      {
        "kind": "road",
        "block": "滩口板道",
        "count": 2,
        "tier": "T4"
      },
      {
        "kind": "ground",
        "block": "潮线空地",
        "count": 2,
        "tier": "T3"
      },
      {
        "kind": "site",
        "block": "滩口收费棚",
        "count": 1,
        "tier": "T3"
      },
      {
        "kind": "event",
        "block": "大潮",
        "count": 1,
        "tier": "T4"
      }
    ],
    "start": [
      0,
      0
    ],
    "facing": "南"
  },
  {
    "id": "crooked-town",
    "slot": "map/T5/2",
    "tier": "T5",
    "name": "曲城",
    "cols": 9,
    "rows": 11,
    "anchor": [
      4,
      5
    ],
    "maxR": 9,
    "cuts": [
      5
    ],
    "bands": [
      "机械带",
      "边缘带"
    ],
    "bandCells": [
      41,
      58
    ],
    "presets": [
      {
        "kind": "road",
        "block": "通城道",
        "count": 2,
        "tier": "T5"
      },
      {
        "kind": "ground",
        "block": "残契空地",
        "count": 3,
        "tier": "T4"
      },
      {
        "kind": "event",
        "block": "城基塌陷",
        "count": 1,
        "tier": "T4"
      }
    ],
    "start": [
      4,
      5
    ],
    "facing": "北"
  },
  {
    "id": "old-harbor",
    "slot": "map/T5/3",
    "tier": "T5",
    "name": "旧港",
    "cols": 12,
    "rows": 8,
    "anchor": [
      6,
      4
    ],
    "maxR": 10,
    "cuts": [
      5
    ],
    "bands": [
      "潮汐带",
      "边缘带"
    ],
    "bandCells": [
      40,
      56
    ],
    "presets": [
      {
        "kind": "road",
        "block": "滩口板道",
        "count": 4,
        "tier": "T4"
      },
      {
        "kind": "ground",
        "block": "港底空地",
        "count": 4,
        "tier": "T4"
      },
      {
        "kind": "site",
        "block": "走私栈桥",
        "count": 1,
        "tier": "T4"
      }
    ],
    "start": [
      6,
      4
    ],
    "facing": "西"
  }
];

export const MAPS_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m]));
