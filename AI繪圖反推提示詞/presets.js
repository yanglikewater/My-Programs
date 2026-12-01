/* ============================================================
 * PromptLens · 五大核心面向定義、專業中英詞庫、經典範例與系統指令
 * ============================================================ */

window.PROMPT_LENS_DATA = (() => {
  // 實戰套用公式黃金預設順序（權重由高到低）：
  // [風格與媒材] + [核心主體與動作] + [環境與背景] + [光影與色彩] + [構圖與鏡頭參數]
  const GOLDEN_ORDER = ["style", "subject", "environment", "lighting", "composition"];

  const DEFAULT_NEGATIVE_PROMPT =
    "low quality, worst quality, blurry, out of focus, deformed hands, extra fingers, bad anatomy, watermark, text, logo, signature, jpeg artifacts, oversaturated";

  const DIMENSIONS = {
    style: {
      id: "style",
      number: "3",
      name: "藝術風格與媒材",
      enName: "Style & Medium",
      formulaLabel: "風格與媒材",
      colorVar: "var(--c-style)",
      description: "決定作品像什麼形式，是控制整體畫風最關鍵的詞彙（實戰公式第一權重）。",
      placeholderEn: "例如：A cinematic photograph, 35mm film aesthetic, hyper-realistic...",
      placeholderZh: "例如：電影感寫實攝影、吉卜力手繪水彩動畫、Unreal Engine 5 寫實 3D 渲染...",
      subAspects: ["媒介類型", "流派與時代", "藝術家 / 工作室參考"],
      tagGroups: [
        {
          title: "媒介類型 (Medium)",
          tags: [
            { zh: "電影感攝影", en: "cinematic photograph" },
            { zh: "真實攝影", en: "photorealistic photography" },
            { zh: "Octane 3D渲染", en: "Octane render, 3D CGI" },
            { zh: "虛幻引擎5", en: "Unreal Engine 5 render" },
            { zh: "古典油畫", en: "oil painting, visible brushstrokes" },
            { zh: "透明水彩", en: "watercolor painting, soft washes" },
            { zh: "日系動漫", en: "Japanese anime style, cel shading" },
            { zh: "扁平向量插畫", en: "flat vector illustration, clean lines" },
            { zh: "數位厚塗概念圖", en: "digital concept art, painterly" },
            { zh: "水墨國畫", en: "traditional ink wash painting" }
          ]
        },
        {
          title: "流派與時代 (Genre & Era)",
          tags: [
            { zh: "賽博龐克", en: "cyberpunk aesthetic" },
            { zh: "蒸氣龐克", en: "steampunk style" },
            { zh: "超現實主義", en: "surrealism, dreamlike" },
            { zh: "極簡主義", en: "minimalism, clean aesthetic" },
            { zh: "復古80年代", en: "retro 1980s aesthetic, synthwave" },
            { zh: "暗黑奇幻", en: "dark fantasy" },
            { zh: "新藝術運動", en: "Art Nouveau style" },
            { zh: "日式昭和復古", en: "nostalgic Showa-era aesthetic" }
          ]
        },
        {
          title: "藝術家 / 工作室參考 (Reference)",
          tags: [
            { zh: "新海誠光影風格", en: "in the style of Makoto Shinkai" },
            { zh: "吉卜力動畫風格", en: "Studio Ghibli inspired aesthetic" },
            { zh: "王家衛電影調性", en: "Wong Kar-wai cinematic mood" },
            { zh: "魏斯安德森對稱美學", en: "Wes Anderson aesthetic" },
            { zh: "莫內印象派筆觸", en: "Impressionist brushwork inspired by Monet" },
            { zh: "國家地理紀實感", en: "National Geographic documentary photography" }
          ]
        }
      ]
    },

    subject: {
      id: "subject",
      number: "1",
      name: "核心主體",
      enName: "Subject",
      formulaLabel: "核心主體與動作",
      colorVar: "var(--c-subject)",
      description: "最優先提取的核心元素：人物特徵、服裝材質配件、動作姿態或物體生物狀態。",
      placeholderEn: "例如：a young East Asian woman in a vintage leather jacket, looking over her shoulder...",
      placeholderZh: "例如：身穿復古皮革外套的年輕東亞女性，微濕的黑髮垂落肩頭，回眸看向鏡頭...",
      subAspects: ["人物特徵", "服裝與配件材質", "動作與姿態", "物體與生物狀態"],
      tagGroups: [
        {
          title: "人物特徵 (Character)",
          tags: [
            { zh: "年輕東亞女性", en: "a young East Asian woman" },
            { zh: "滄桑中年男子", en: "a weathered middle-aged man" },
            { zh: "銀髮少女", en: "a young girl with flowing silver hair" },
            { zh: "細膩神情", en: "expressive eyes, subtle melancholic expression" },
            { zh: "柔和微笑", en: "gentle serene smile" },
            { zh: "自然雀斑肌理", en: "natural skin texture with light freckles" }
          ]
        },
        {
          title: "服裝與配件材質 (Apparel & Material)",
          tags: [
            { zh: "復古皮革外套", en: "wearing a vintage distressed leather jacket" },
            { zh: "飄逸絲綢長裙", en: "flowing silk gown" },
            { zh: "水洗丹寧牛仔", en: "washed denim jacket" },
            { zh: "機能風科技服飾", en: "futuristic techwear outfit" },
            { zh: "精緻金屬飾品", en: "intricate silver jewelry accessories" },
            { zh: "透明雨傘", en: "holding a clear plastic umbrella" }
          ]
        },
        {
          title: "動作與姿態 (Pose & Gaze)",
          tags: [
            { zh: "凝視鏡頭", en: "looking directly at the camera" },
            { zh: "側臉回眸", en: "looking over shoulder in three-quarter profile" },
            { zh: "動態奔跑感", en: "captured mid-stride with dynamic motion" },
            { zh: "靜坐沉思", en: "sitting quietly in contemplation" },
            { zh: "雙手捧物", en: "gently holding with both hands" }
          ]
        },
        {
          title: "物體與生物狀態 (Object / Creature)",
          tags: [
            { zh: "生鏽斑駁金屬", en: "rusted and weathered metallic surface" },
            { zh: "全新拋光質感", en: "pristine polished chrome finish" },
            { zh: "破碎裂紋細節", en: "cracked and shattered ceramic texture" },
            { zh: "蓬鬆毛髮細節", en: "detailed fluffy fur texture" }
          ]
        }
      ]
    },

    environment: {
      id: "environment",
      number: "2",
      name: "環境與背景",
      enName: "Environment & Background",
      formulaLabel: "環境與背景",
      colorVar: "var(--c-environment)",
      description: "決定主體身處的時空與故事感：地點、遠景細節、天氣季節與景深虛化。",
      placeholderEn: "例如：standing in a rainy Tokyo alleyway at night, wet pavement reflecting neon signs...",
      placeholderZh: "例如：夜晚下著細雨的東京小巷，潮濕柏油路面映出遠方招牌倒影，背景柔和虛化...",
      subAspects: ["場景地點", "背景細節與天氣季節", "景深處理"],
      tagGroups: [
        {
          title: "場景地點 (Location)",
          tags: [
            { zh: "雨夜東京小巷", en: "in a rainy Tokyo alleyway at night" },
            { zh: "溫暖木質咖啡廳", en: "inside a cozy wooden artisan cafe" },
            { zh: "賽博龐克房間", en: "in a cluttered cyberpunk apartment filled with monitors" },
            { zh: "迷霧古老森林", en: "deep inside a misty ancient forest" },
            { zh: "未來科幻都市", en: "sprawling futuristic megacity skyline" },
            { zh: "日落靜謐海邊", en: "along a tranquil coastal beach" },
            { zh: "純色極簡棚景", en: "against a clean minimalist studio backdrop" }
          ]
        },
        {
          title: "天氣、季節與細節 (Atmosphere & Weather)",
          tags: [
            { zh: "細雨濕潤地面", en: "gentle rain, wet reflective pavement" },
            { zh: "晨間薄霧", en: "soft morning mist floating in the air" },
            { zh: "飄落櫻花", en: "drifting cherry blossom petals in spring" },
            { zh: "紛飛白雪", en: "softly falling winter snow" },
            { zh: "懸浮微塵粒子", en: "floating dust motes in the air" },
            { zh: "霓虹招牌倒影", en: "glowing neon signs reflecting on puddles" }
          ]
        },
        {
          title: "景深處理 (Depth of Field)",
          tags: [
            { zh: "淺景深夢幻散景", en: "shallow depth of field, creamy bokeh background" },
            { zh: "背景清晰深景深", en: "deep depth of field, crisp background details" },
            { zh: "前景虛化層次", en: "softly blurred foreground elements for depth" }
          ]
        }
      ]
    },

    lighting: {
      id: "lighting",
      number: "4",
      name: "光影與色彩",
      enName: "Lighting & Color",
      formulaLabel: "光影與色彩",
      colorVar: "var(--c-lighting)",
      description: "決定畫面的氛圍、立體感與情緒張力：光源類型、光影特效與色彩基調。",
      placeholderEn: "例如：volumetric lighting, glowing neon rim light, moody teal and orange color palette...",
      placeholderZh: "例如：體積光穿透雨霧、霓虹輪廓光勾勒髮絲、電影感青橙冷暖對比色調...",
      subAspects: ["光源類型", "光影效果", "色彩基調"],
      tagGroups: [
        {
          title: "光源類型 (Light Source)",
          tags: [
            { zh: "黃金時刻暖陽", en: "warm golden hour sunlight" },
            { zh: "柔和自然窗光", en: "soft natural window light" },
            { zh: "霓虹街燈光", en: "vibrant neon street lighting" },
            { zh: "攝影棚柔光箱", en: "soft diffused studio softbox lighting" },
            { zh: "溫暖搖曳燭光", en: "intimate flickering candlelight" },
            { zh: "藍調時刻微光", en: "cool blue hour twilight" }
          ]
        },
        {
          title: "光影效果 (Lighting Effect)",
          tags: [
            { zh: "逆光光暈", en: "dramatic backlighting" },
            { zh: "體積光 / 耶穌光", en: "volumetric lighting, god rays" },
            { zh: "強烈明暗對比", en: "chiaroscuro high-contrast lighting" },
            { zh: "髮絲輪廓光", en: "crisp rim light outlining the silhouette" },
            { zh: "柔和漫射陰影", en: "soft ambient occlusion and gentle shadows" },
            { zh: "焦散水波光影", en: "shimmering water caustics" }
          ]
        },
        {
          title: "色彩基調 (Color Palette)",
          tags: [
            { zh: "電影青橙雙色調", en: "moody teal and orange color palette" },
            { zh: "低飽和莫蘭迪色", en: "muted Morandi pastel color palette" },
            { zh: "黑白高對比", en: "high-contrast monochrome black and white" },
            { zh: "暖金琥珀色調", en: "warm amber and golden tones" },
            { zh: "冷冽賽博紫藍", en: "cool cyan and magenta neon palette" },
            { zh: "高飽和鮮豔色彩", en: "rich vibrant high-saturation colors" }
          ]
        }
      ]
    },

    composition: {
      id: "composition",
      number: "5",
      name: "構圖與鏡頭參數",
      enName: "Composition & Camera",
      formulaLabel: "構圖與鏡頭參數",
      colorVar: "var(--c-composition)",
      description: "大幅提升攝影與電影感還原度：景別、視角、構圖法則與相機鏡頭質感。",
      placeholderEn: "例如：medium shot, eye-level perspective, rule of thirds, 35mm lens, subtle film grain...",
      placeholderZh: "例如：中景半身構圖、三分法偏移主體、35mm 電影鏡頭、細微底片顆粒質感...",
      subAspects: ["景別", "拍攝視角", "構圖法則", "相機與鏡頭質感"],
      tagGroups: [
        {
          title: "景別 (Shot Size)",
          tags: [
            { zh: "特寫鏡頭", en: "close-up portrait" },
            { zh: "極致微距", en: "extreme macro close-up" },
            { zh: "半身中景", en: "medium shot" },
            { zh: "全身照", en: "full body shot" },
            { zh: "大遠景", en: "expansive wide shot" },
            { zh: "過肩鏡頭", en: "over-the-shoulder shot" }
          ]
        },
        {
          title: "視角 (Camera Angle)",
          tags: [
            { zh: "平視視角", en: "eye-level angle" },
            { zh: "低角度仰視", en: "dramatic low-angle shot" },
            { zh: "高角度俯視", en: "high-angle shot" },
            { zh: "鳥瞰上帝視角", en: "bird's-eye view, top-down" },
            { zh: "魚眼廣角變形", en: "fisheye lens perspective" },
            { zh: "荷蘭傾斜角", en: "Dutch tilt angle" }
          ]
        },
        {
          title: "構圖法則 (Composition)",
          tags: [
            { zh: "三分法構圖", en: "rule of thirds composition" },
            { zh: "中心對稱", en: "centered symmetrical composition" },
            { zh: "引導線構圖", en: "strong leading lines" },
            { zh: "極簡留白", en: "generous negative space" },
            { zh: "框中框構圖", en: "natural framing through doorway" }
          ]
        },
        {
          title: "相機與鏡頭質感 (Lens & Texture)",
          tags: [
            { zh: "35mm 人文定焦", en: "shot on 35mm lens" },
            { zh: "85mm 人像鏡頭", en: "85mm f/1.4 portrait lens" },
            { zh: "24mm 廣角史詩感", en: "24mm wide-angle lens" },
            { zh: "底片顆粒感", en: "authentic 35mm film grain" },
            { zh: "動態模糊張力", en: "subtle motion blur" },
            { zh: "變形寬銀幕鏡頭", en: "anamorphic lens flare, widescreen" }
          ]
        }
      ]
    }
  };

  // 經典範例庫（首筆即為需求中的雨夜東京霓虹範例）
  const SAMPLE_PRESETS = [
    {
      id: "tokyo-rain-neon",
      title: "雨夜東京霓虹街頭（實戰經典範例）",
      badge: "電影寫實攝影",
      bannerGradient: "linear-gradient(135deg, #0f2027 0%, #203a43 45%, #c85a17 100%)",
      aspectRatio: "16:9",
      desc: "示範高權重電影攝影詞彙如何與人物、雨夜霓虹環境及青橙色調完美銜接。",
      dimensions: {
        style: {
          en: "A cinematic photograph",
          zh: "電影感寫實攝影風格",
          notes: ["媒介：真實電影攝影", "時代調性：現代都會霓虹"]
        },
        subject: {
          en: "of a young woman in a vintage leather jacket, dark hair slightly damp from rain, gazing thoughtfully toward the side",
          zh: "身穿復古皮革外套的年輕女性，黑髮微濕，側望沉思",
          notes: ["人物：年輕女性、微濕黑髮", "服裝：復古皮革夾克", "姿態：站姿、側視"]
        },
        environment: {
          en: "standing in a rainy Tokyo alleyway at night, glowing neon signs reflecting on wet pavement",
          zh: "站在夜晚下雨的東京小巷中，發光的霓虹招牌倒映在潮濕路面上",
          notes: ["地點：東京小巷夜景", "天氣：細雨、濕地反光"]
        },
        lighting: {
          en: "volumetric lighting, soft neon rim light, moody teal and orange color palette",
          zh: "體積光穿透雨霧、柔和霓虹輪廓光、沉鬱電影青橙雙色調",
          notes: ["光源：霓虹街燈", "光效：體積光與輪廓光", "色彩：青橙對比"]
        },
        composition: {
          en: "medium shot, 35mm lens, shallow depth of field, subtle film grain",
          zh: "半身中景、35mm 鏡頭、淺景深虛化、細緻底片顆粒感",
          notes: ["景別：半身像", "鏡頭：35mm 淺景深", "質感：底片顆粒"]
        }
      },
      negative: DEFAULT_NEGATIVE_PROMPT
    },
    {
      id: "ghibli-forest-train",
      title: "奇幻苔蘚森林與蒸汽列車",
      badge: "吉卜力手繪水彩",
      bannerGradient: "linear-gradient(135deg, #134e5e 0%, #3b8d63 55%, #d4a359 100%)",
      aspectRatio: "16:9",
      desc: "示範插畫媒材與工作室風格參考，適合替換不同季節或交通工具主體。",
      dimensions: {
        style: {
          en: "Studio Ghibli inspired hand-painted watercolor and gouache anime illustration, painterly brushwork",
          zh: "吉卜力風格手繪水彩與不透明水彩動畫插畫，保留溫暖筆觸",
          notes: ["媒介：手繪水彩插畫", "風格參考：吉卜力工作室"]
        },
        subject: {
          en: "a young traveler with a straw hat and canvas backpack standing beside an antique weathered emerald-green steam train",
          zh: "頭戴草帽、背著帆布後背包的年輕旅人，站在一輛斑駁復古的祖母綠蒸汽火車旁",
          notes: ["人物：旅人、草帽與帆布包", "物體：老舊祖母綠蒸汽火車"]
        },
        environment: {
          en: "at a hidden mossy forest station surrounded by towering ancient cedar trees, drifting wildflowers and misty mountains in the distance",
          zh: "隱身於長滿青苔的森林秘境車站，周圍是參天古杉、飄散野花與遠方薄霧山巒",
          notes: ["地點：森林秘境車站", "氛圍：微霧與自然植被"]
        },
        lighting: {
          en: "warm afternoon sunbeams filtering through the canopy, volumetric god rays, lush verdant green and warm cream color palette",
          zh: "午後暖陽穿透樹冠形成耶穌光，翠綠與柔和奶油暖色基調",
          notes: ["光源：午後自然陽光", "光效：樹冠體積光", "色彩：翠綠暖金"]
        },
        composition: {
          en: "expansive wide shot, leading lines along the rusted railway tracks, balanced rule of thirds composition",
          zh: "大遠景構圖，順著生鏽鐵軌延伸的引導線與三分法平衡配置",
          notes: ["景別：大遠景", "構圖：鐵軌引導線與三分法"]
        }
      },
      negative: "3D CGI, photorealistic, harsh neon, cluttered text, dark horror, watermark"
    },
    {
      id: "cyberpunk-atelier",
      title: "賽博龐克高空機械義體工坊",
      badge: "UE5 科幻概念圖",
      bannerGradient: "linear-gradient(135deg, #1a103c 0%, #5b21b6 50%, #06b6d4 100%)",
      aspectRatio: "3:2",
      desc: "高密度細節場景示範，清楚拆解 3D 渲染引擎、複雜室內背景與多色霓虹光源。",
      dimensions: {
        style: {
          en: "Hyper-detailed Unreal Engine 5 concept art, Octane render, cyberpunk sci-fi aesthetic",
          zh: "超高細節虛幻引擎 5 概念藝術、Octane 3D 渲染、賽博龐克科幻美學",
          notes: ["媒介：UE5 + Octane 3D 渲染", "流派：賽博龐克"]
        },
        subject: {
          en: "a female cybernetic engineer wearing translucent holographic visor and worn techwear apron, soldering a glowing mechanical hand on a workbench",
          zh: "配戴半透明全息護目鏡與舊化機能圍裙的女性義體工程師，正在工作台焊接發光的機械手",
          notes: ["人物：義體工程師", "服裝：機能圍裙與全息鏡", "動作：焊接機械手"]
        },
        environment: {
          en: "inside a cramped high-rise workshop overlooking a rain-streaked futuristic megacity through floor-to-ceiling windows, shelves packed with glowing vacuum tubes and cables",
          zh: "位於高空狹窄工坊內，落地窗外是雨痕斑駁的未來巨型都市，架上堆滿發光真空管與線纜",
          notes: ["地點：高空賽博工坊", "背景：落地窗外未來城市夜景"]
        },
        lighting: {
          en: "intense cyan and magenta neon reflections, warm orange sparks from the soldering iron, dramatic rim lighting and deep shadows",
          zh: "強烈青色與洋紅霓虹反光、烙鐵迸發的暖橘火花、戲劇性輪廓光與深邃陰影",
          notes: ["光源：霓虹光＋焊接火花", "色彩：青紫與暖橘高對比"]
        },
        composition: {
          en: "over-the-shoulder medium-wide shot, 24mm anamorphic lens, rich depth layers with blurred foreground tools",
          zh: "過肩中遠景、24mm 變形寬銀幕鏡頭，前景工具微虛化營造豐富空間層次",
          notes: ["景別：過肩中遠景", "鏡頭：24mm 變形鏡、前景虛化"]
        }
      },
      negative: "flat 2D, cartoon, bright daylight, blurry details, low poly, watermark"
    },
    {
      id: "chiaroscuro-oil-portrait",
      title: "巴洛克明暗對比古典油畫人像",
      badge: "古典油畫媒材",
      bannerGradient: "linear-gradient(135deg, #1c120c 0%, #6b3e26 55%, #d9a05b 100%)",
      aspectRatio: "4:5",
      desc: "展示古典油畫筆觸、絲絨服裝材質與林布蘭式 Chiaroscuro 光影拆解。",
      dimensions: {
        style: {
          en: "Classical Baroque oil painting on canvas, rich impasto brushwork, museum-grade fine art texture",
          zh: "古典巴洛克畫布油畫，厚塗油彩筆觸與美術館級典藏質感",
          notes: ["媒介：畫布油畫、厚塗筆觸", "時代：巴洛克古典"]
        },
        subject: {
          en: "an aristocratic violinist with curly auburn hair, dressed in a deep burgundy velvet coat with lace collar, eyes closed in emotional focus while playing an antique wooden violin",
          zh: "一頭紅褐捲髮的貴族小提琴家，身著深酒紅絲絨大衣與蕾絲領口，閉眼投入地演奏古董木質小提琴",
          notes: ["人物：紅褐捲髮小提琴家", "服裝：酒紅絲絨與蕾絲", "動作：閉眼拉奏小提琴"]
        },
        environment: {
          en: "inside a dimly lit historic wood-paneled chamber with faint sheet music and an antique candelabra softly receding into darkness",
          zh: "昏暗典雅的古老木鑲板琴房，樂譜與古典燭台隱約融入深邃暗色背景中",
          notes: ["地點：古典木鑲板室內", "景深：暗部自然隱沒"]
        },
        lighting: {
          en: "dramatic chiaroscuro Rembrandt lighting from a single side candle source, warm golden amber highlights against velvety obsidian shadows",
          zh: "單側燭光形成的戲劇性林布蘭明暗對比光影，暖金琥珀高光映襯絲絨般黑曜陰影",
          notes: ["光源：單側燭光", "光效：Chiaroscuro 明暗對比", "色彩：暖金與深棕黑"]
        },
        composition: {
          en: "three-quarter portrait close-up, slightly low angle, centered classical triangle composition, fine canvas craquelure",
          zh: "四分之三側面特寫人像、微仰角、古典正三角形中心構圖，帶有細緻畫布冰裂紋理",
          notes: ["景別：特寫肖像", "構圖：古典三角中心構圖"]
        }
      },
      negative: "modern photography, digital smooth skin, neon colors, anime, plastic texture, watermark"
    }
  ];

  // 建立給 Vision AI 或外部聊天 AI 使用的結構化反推 System Prompt
  function buildVisionInstruction({ detailLevel = "balanced", targetEngine = "universal" } = {}) {
    const detailDesc = {
      concise: "精簡凝練，每個面向 12~20 個英文單字，聚焦最具辨識度的核心關鍵詞。",
      balanced: "均衡專業，每個面向 18~35 個英文單字，精準捕捉靈魂與可替換細節。",
      ultra: "極致電影級細節，每個面向 30~55 個英文單字，深入刻畫材質、微表情、光學與空氣感。"
    }[detailLevel] || "均衡專業。";

    const engineHint = {
      universal: "自然流暢的英文 AI 繪圖描述語句（適合 Flux / Imagen / DALL-E）。",
      midjourney: "偏向 Midjourney v6 偏好的精準視覺名詞與攝影術語短語。",
      sd: "偏向 Stable Diffusion / ComfyUI 友善的逗號分隔標籤化英文描述。"
    }[targetEngine] || "自然流暢的英文描述。";

    return `你是一位頂尖的「AI 繪圖逆向工程師（Image-to-Prompt 專家）」。
請仔細觀察使用者提供的圖片，將其精準拆解為以下 5 大核心面向，確保重建時能抓住原圖的靈魂，同時每個面向獨立清楚、方便後續局部替換微調：

1. style（藝術風格與媒材 Style & Medium）：媒介類型（真實攝影、3D渲染、油畫、水彩、動漫、向量等）、流派與時代、藝術家或工作室調性。
2. subject（核心主體 Subject）：人物特徵（性別、年齡、人種、髮型髮色、五官、表情）、服裝材質與配件、動作姿態與視線方向；若是靜物/動物，描述品種、材質與狀態。
3. environment（環境與背景 Environment & Background）：場景地點（室內/室外）、遠景與環境細節、天氣與季節氛圍、景深處理（如 Bokeh / shallow depth of field）。
4. lighting（光影與色彩 Lighting & Color）：光源類型（自然光、黃金時刻、霓虹、棚光、燭光）、光影效果（逆光、體積光、明暗對比、輪廓光）、色彩基調（冷暖、飽和度、雙色調等）。
5. composition（構圖與鏡頭參數 Composition & Camera）：景別（特寫/半身/全身/大遠景）、視角（平視/仰視/俯視/魚眼）、構圖法則（三分法/對稱/引導線/留白）、鏡頭與質感（35mm/85mm/底片顆粒/動態模糊）。

寫作規範：
- 精細度：${detailDesc}
- 目標風格：${engineHint}
- 五個面向的英文片段依序串接後，必須構成通順且不重複的實戰提示詞：[style] + [subject] + [environment] + [lighting] + [composition]。

請**只回傳嚴格合法的 JSON**（不要加多餘前言或結語），格式如下：
{
  "title": "為這張圖起一個簡短的繁體中文標題（12字內）",
  "aspectRatio": "建議長寬比，例如 16:9、3:2、4:5 或 1:1",
  "style": {
    "en": "英文風格與媒材描述",
    "zh": "繁體中文翻譯與說明",
    "notes": ["媒介：...", "流派/參考：..."]
  },
  "subject": {
    "en": "英文核心主體與動作描述",
    "zh": "繁體中文翻譯與說明",
    "notes": ["特徵：...", "服裝/材質：...", "動作/狀態：..."]
  },
  "environment": {
    "en": "英文環境與背景描述",
    "zh": "繁體中文翻譯與說明",
    "notes": ["地點：...", "天氣/細節：...", "景深：..."]
  },
  "lighting": {
    "en": "英文光影與色彩描述",
    "zh": "繁體中文翻譯與說明",
    "notes": ["光源：...", "光影效果：...", "色彩基調：..."]
  },
  "composition": {
    "en": "英文構圖與鏡頭參數描述",
    "zh": "繁體中文翻譯與說明",
    "notes": ["景別/視角：...", "構圖/鏡頭：..."]
  },
  "negative": "針對此畫面建議的英文負面提示詞（Negative Prompt）"
}`;
  }

  return {
    GOLDEN_ORDER,
    DEFAULT_NEGATIVE_PROMPT,
    DIMENSIONS,
    SAMPLE_PRESETS,
    buildVisionInstruction
  };
})();
