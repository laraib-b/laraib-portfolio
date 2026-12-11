var SVGNS = 'http://www.w3.org/2000/svg';
var MAP_W = 1000;
var MAP_H = 600;
var PROJECT_IDS = ['sj', 'spl', 'fd', 'bclr', 'nlp', 'cycle', 'hk', 'nsort', 'sd', 'bd', 'fc'];

var MAP_META = {
  sj: { label: 'Stream Joins', type: 'project', jump: 'sj', note: 'MESHJOIN on paper → code' },
  spl: { label: 'Stock Portfolio Opt.', type: 'project', jump: 'spl', note: 'optimize + stress-test allocations' },
  fd: { label: 'Fraud Detection', type: 'project', jump: 'fd', note: 'imbalanced data lesson' },
  bclr: { label: 'Breast Cancer LR', type: 'project', jump: 'bclr', note: 'interpretable baseline' },
  nlp: { label: 'Sentiment Analysis', type: 'project', jump: 'nlp', note: 'classical NLP still useful' },
  cycle: { label: 'Cycle', type: 'project', jump: 'cycle', note: 'hail mary — app + RAG buddy' },
  hk: { label: 'Hamara Kisaan', type: 'project', jump: 'hk', note: 'probably my most meaningful project' },
  nsort: { label: 'AI Email Sorter', type: 'project', jump: 'nsort', note: 'first n8n project that actually worked' },
  sd: { label: 'Self-Driving Car', type: 'project', jump: 'sd', note: 'my first robotics project' },
  bd: { label: 'Bulk Downloader', type: 'project', jump: 'bd' },
  fc: { label: 'FAST Cafe', type: 'project', jump: 'fc' },
  sql: { label: 'SQL', type: 'skill' },
  warehouse: { label: 'Warehousing', type: 'skill' },
  numpy: { label: 'NumPy', type: 'skill' },
  pandas: { label: 'pandas', type: 'skill' },
  seaborn: { label: 'seaborn', type: 'skill' },
  quant: { label: 'Quant Finance', type: 'skill' },
  shrinkage: { label: 'Cov. Shrinkage', type: 'skill' },
  sklearn: { label: 'scikit-learn', type: 'skill' },
  smote: { label: 'SMOTE', type: 'skill' },
  tfidf: { label: 'TF-IDF', type: 'skill' },
  backtest: { label: 'Backtesting', type: 'skill' },
  tensorflow: { label: 'TensorFlow', type: 'skill' },
  opencv: { label: 'OpenCV', type: 'skill' },
  flask: { label: 'Flask', type: 'skill' },
  fastapi: { label: 'FastAPI', type: 'skill' },
  react: { label: 'React', type: 'skill' },
  supabase: { label: 'Supabase', type: 'skill' },
  openai: { label: 'OpenAI', type: 'skill' },
  n8n: { label: 'n8n', type: 'skill' },
  esp32: { label: 'ESP32', type: 'skill' },
  mqtt: { label: 'MQTT', type: 'skill' },
  javascript: { label: 'JavaScript', type: 'skill' },
  chromeapi: { label: 'Chrome API', type: 'skill' }
};

/*
 * Node positions: prefer MAP_SAVED_POSITIONS from map-saved-positions.js
 * (owner-arranged). Otherwise map.js runs the automatic fCoSE layout.
 */

var MAP_LINKS = [
  ['sj', 'sql'], ['sj', 'warehouse'],
  ['spl', 'numpy'], ['spl', 'pandas'], ['spl', 'backtest'], ['spl', 'quant'], ['spl', 'shrinkage'],
  ['fd', 'sklearn'], ['fd', 'smote'], ['fd', 'pandas'], ['fd', 'seaborn'],
  ['bclr', 'sklearn'], ['bclr', 'pandas'], ['bclr', 'seaborn'],
  ['nlp', 'tfidf'], ['nlp', 'sklearn'], ['nlp', 'pandas'],
  ['cycle', 'fastapi'], ['cycle', 'react'], ['cycle', 'supabase'], ['cycle', 'openai'],
  ['hk', 'tensorflow'], ['hk', 'opencv'], ['hk', 'flask'], ['hk', 'react'],
  ['nsort', 'n8n'], ['nsort', 'openai'],
  ['sd', 'opencv'], ['sd', 'esp32'], ['sd', 'mqtt'],
  ['bd', 'javascript'], ['bd', 'chromeapi'],
  ['fc', 'javascript']
];
