/** Owner-provided GymStar 3.10 report schema (92 fields); no report persistence contract is invented. */
export interface InbodyField { group: string; key: string; label: string; unit: string; type: string; max?: number; maxLength?: number; signed?: boolean; positive?: boolean; basic?: boolean; options?: string[][] }
export const inbodyGroups: string[][] = [
  [
    "meta",
    "Thông tin phiếu đo",
    "Ngày đo và thông tin nhận diện trên phiếu."
  ],
  [
    "composition",
    "Thành phần cơ thể",
    "Nhập lại kết quả đo. Mỡ cơ thể và cơ xương đã có được giữ nguyên."
  ],
  [
    "references",
    "Khoảng tham chiếu trên phiếu",
    "Không bắt buộc. Chép khoảng thấp/cao từ phiếu đo của bạn."
  ],
  [
    "analysis",
    "Phân tích cơ, mỡ và béo phì",
    "Các tỷ lệ so với chuẩn là số được in trên phiếu, không tự suy ra."
  ],
  [
    "lean",
    "Khối không mỡ từng vùng",
    "Khối không mỡ không đồng nghĩa với khối lượng cơ xương."
  ],
  [
    "fat",
    "Khối lượng mỡ từng vùng",
    "Tay phải/trái, thân mình và chân phải/trái."
  ],
  [
    "control",
    "Điểm số và kiểm soát cân nặng",
    "Các mức tăng/giảm có thể nhập số âm hoặc dương."
  ],
  [
    "research",
    "Chỉ số nghiên cứu",
    "BMR, mỡ nội tạng, SMI và các thông số trên phiếu."
  ],
  [
    "impedance",
    "Trở kháng điện",
    "Đơn vị Ω. Hai tần số 20 kHz và 100 kHz như phiếu mẫu."
  ],
  [
    "exercise",
    "Calo tiêu hao theo hoạt động",
    "Kết quả tham khảo cho 30 phút. Chỉ nhập nếu đã có dữ liệu."
  ]
];
export const inbodyFields: InbodyField[] = [
  {
    "group": "meta",
    "key": "measuredAt",
    "label": "Ngày giờ đo",
    "unit": "",
    "type": "datetime-local"
  },
  {
    "group": "meta",
    "key": "device",
    "label": "Thiết bị đo",
    "unit": "",
    "type": "text",
    "maxLength": 50
  },
  {
    "group": "composition",
    "key": "totalBodyWaterL",
    "label": "Nước toàn phần",
    "unit": "L",
    "type": "number"
  },
  {
    "group": "composition",
    "key": "proteinKg",
    "label": "Protein",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "composition",
    "key": "mineralsKg",
    "label": "Khoáng chất",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "composition",
    "key": "bodyFatMassKg",
    "label": "Khối lượng mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "composition",
    "key": "fatFreeMassKg",
    "label": "Khối không mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "composition",
    "key": "bodyFatPercent",
    "label": "Tỷ lệ mỡ cơ thể",
    "unit": "%",
    "type": "number",
    "basic": true,
    "max": 100
  },
  {
    "group": "composition",
    "key": "skeletalMuscleKg",
    "label": "Cơ xương toàn thân",
    "unit": "kg",
    "type": "number",
    "basic": true,
    "positive": true
  },
  {
    "group": "references",
    "key": "ref_totalBodyWaterL_low",
    "label": "Nước · thấp",
    "unit": "L",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_totalBodyWaterL_high",
    "label": "Nước · cao",
    "unit": "L",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_proteinKg_low",
    "label": "Protein · thấp",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_proteinKg_high",
    "label": "Protein · cao",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_mineralsKg_low",
    "label": "Khoáng · thấp",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_mineralsKg_high",
    "label": "Khoáng · cao",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_bodyFatMassKg_low",
    "label": "Mỡ · thấp",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_bodyFatMassKg_high",
    "label": "Mỡ · cao",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_weightKg_low",
    "label": "Cân nặng · thấp",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_weightKg_high",
    "label": "Cân nặng · cao",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_fatFreeMassKg_low",
    "label": "Khối không mỡ · thấp",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_fatFreeMassKg_high",
    "label": "Khối không mỡ · cao",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_bmrKcal_low",
    "label": "BMR · thấp",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_bmrKcal_high",
    "label": "BMR · cao",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_obesityDegree_low",
    "label": "Mức độ béo phì · thấp",
    "unit": "%",
    "type": "number"
  },
  {
    "group": "references",
    "key": "ref_obesityDegree_high",
    "label": "Mức độ béo phì · cao",
    "unit": "%",
    "type": "number"
  },
  {
    "group": "analysis",
    "key": "weightPct",
    "label": "Cân nặng / chuẩn",
    "unit": "%",
    "type": "number"
  },
  {
    "group": "analysis",
    "key": "smmPct",
    "label": "Cơ xương / chuẩn",
    "unit": "%",
    "type": "number"
  },
  {
    "group": "analysis",
    "key": "fatMassPct",
    "label": "Khối mỡ / chuẩn",
    "unit": "%",
    "type": "number"
  },
  {
    "group": "analysis",
    "key": "bmi",
    "label": "BMI trên phiếu",
    "unit": "kg/m²",
    "type": "number"
  },
  {
    "group": "analysis",
    "key": "bmiState",
    "label": "Đánh giá BMI",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "analysis",
    "key": "pbfState",
    "label": "Đánh giá tỷ lệ mỡ",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "lean",
    "key": "lean_RA",
    "label": "Tay phải · khối không mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "lean",
    "key": "leanState_RA",
    "label": "Tay phải · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "fat",
    "key": "fat_RA",
    "label": "Tay phải · khối mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "fat",
    "key": "fatState_RA",
    "label": "Tay phải · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "lean",
    "key": "lean_LA",
    "label": "Tay trái · khối không mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "lean",
    "key": "leanState_LA",
    "label": "Tay trái · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "fat",
    "key": "fat_LA",
    "label": "Tay trái · khối mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "fat",
    "key": "fatState_LA",
    "label": "Tay trái · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "lean",
    "key": "lean_TR",
    "label": "Thân mình · khối không mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "lean",
    "key": "leanState_TR",
    "label": "Thân mình · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "fat",
    "key": "fat_TR",
    "label": "Thân mình · khối mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "fat",
    "key": "fatState_TR",
    "label": "Thân mình · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "lean",
    "key": "lean_RL",
    "label": "Chân phải · khối không mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "lean",
    "key": "leanState_RL",
    "label": "Chân phải · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "fat",
    "key": "fat_RL",
    "label": "Chân phải · khối mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "fat",
    "key": "fatState_RL",
    "label": "Chân phải · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "lean",
    "key": "lean_LL",
    "label": "Chân trái · khối không mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "lean",
    "key": "leanState_LL",
    "label": "Chân trái · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "fat",
    "key": "fat_LL",
    "label": "Chân trái · khối mỡ",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "fat",
    "key": "fatState_LL",
    "label": "Chân trái · đánh giá",
    "unit": "",
    "type": "select",
    "options": [
      [
        "",
        "Chưa nhập"
      ],
      [
        "under",
        "Dưới chuẩn"
      ],
      [
        "normal",
        "Bình thường"
      ],
      [
        "over",
        "Trên chuẩn"
      ]
    ]
  },
  {
    "group": "control",
    "key": "score",
    "label": "Điểm InBody",
    "unit": "/100",
    "type": "number"
  },
  {
    "group": "control",
    "key": "targetWeightKg",
    "label": "Cân nặng mục tiêu",
    "unit": "kg",
    "type": "number"
  },
  {
    "group": "control",
    "key": "weightControlKg",
    "label": "Điều chỉnh cân nặng",
    "unit": "kg",
    "type": "number",
    "signed": true
  },
  {
    "group": "control",
    "key": "fatControlKg",
    "label": "Điều chỉnh mỡ",
    "unit": "kg",
    "type": "number",
    "signed": true
  },
  {
    "group": "control",
    "key": "muscleControlKg",
    "label": "Điều chỉnh cơ",
    "unit": "kg",
    "type": "number",
    "signed": true
  },
  {
    "group": "research",
    "key": "waistHipRatio",
    "label": "Tỷ lệ eo / hông",
    "unit": "",
    "type": "number"
  },
  {
    "group": "research",
    "key": "visceralFatLevel",
    "label": "Mỡ nội tạng",
    "unit": "cấp độ",
    "type": "number"
  },
  {
    "group": "research",
    "key": "bmrKcal",
    "label": "Chuyển hóa cơ bản BMR",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "research",
    "key": "obesityDegree",
    "label": "Mức độ béo phì",
    "unit": "%",
    "type": "number"
  },
  {
    "group": "research",
    "key": "smi",
    "label": "Chỉ số cơ xương SMI",
    "unit": "kg/m²",
    "type": "number"
  },
  {
    "group": "research",
    "key": "recommendedKcal",
    "label": "Năng lượng khuyến nghị",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_20_RA",
    "label": "20 kHz · Tay phải",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_20_LA",
    "label": "20 kHz · Tay trái",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_20_TR",
    "label": "20 kHz · Thân mình",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_20_RL",
    "label": "20 kHz · Chân phải",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_20_LL",
    "label": "20 kHz · Chân trái",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_100_RA",
    "label": "100 kHz · Tay phải",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_100_LA",
    "label": "100 kHz · Tay trái",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_100_TR",
    "label": "100 kHz · Thân mình",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_100_RL",
    "label": "100 kHz · Chân phải",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "impedance",
    "key": "imp_100_LL",
    "label": "100 kHz · Chân trái",
    "unit": "Ω",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_golf",
    "label": "Golf",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_walking",
    "label": "Đi bộ",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_badminton",
    "label": "Cầu lông",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_tennis",
    "label": "Tennis",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_boxing",
    "label": "Quyền anh",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_climbing",
    "label": "Leo núi",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_aerobics",
    "label": "Aerobic",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_soccer",
    "label": "Bóng đá",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_fencing",
    "label": "Kiếm đạo",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_squash",
    "label": "Squash",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_gateball",
    "label": "Gateball",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_yoga",
    "label": "Yoga",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_tableTennis",
    "label": "Bóng bàn",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_cycling",
    "label": "Đạp xe",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_racquetball",
    "label": "Racquetball",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_jumpRope",
    "label": "Nhảy dây",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_jogging",
    "label": "Chạy bộ",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_swimming",
    "label": "Bơi",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_basketball",
    "label": "Bóng rổ",
    "unit": "kcal",
    "type": "number"
  },
  {
    "group": "exercise",
    "key": "exercise_taekwondo",
    "label": "Taekwondo",
    "unit": "kcal",
    "type": "number"
  }
];
