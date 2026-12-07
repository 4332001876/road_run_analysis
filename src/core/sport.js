// 运动类型的统一写法。
//
// TCX 的 Sport 属性规范里只有 Running / Biking / Other 三个值；GPX 的 <type> 是随便写的文字，
// 各家不一样：Strava 写 running、cycling，佳明写 running、trail_running、treadmill_running、
// track_running …，高驰不管路跑越野都写 running。
//
// 归一成五种情况，后面的分类（features.js 的 classify）照这个来：
//   'Running'        只说了是跑步，没说哪一种 —— 是路跑、越野还是室内，由数据判断（爬升、GPS 点的比例）。
//                    高驰的越野也写 running，所以通用的“跑步”不能直接当路跑，也不能直接当越野
//   'TrailRunning'   文件明说了是越野跑 —— 以它为准。越野赛里也有平路，一段爬升不到门槛的越野跑不该被改判成路跑
//   'IndoorRunning'  文件明说了是跑步机 / 室内 / 虚拟跑 —— 以它为准。这类文件常带一条模拟出来的轨迹
//                    （虚拟跑软件画的路线、室内时漂着的定位），看上去“有 GPS”，但距离和配速不是在路上跑出来的
//   ''               文件没说（没写，或者写的是看不懂的编码）—— 全看数据
//   其它             别的运动，原样留着（Biking / cycling / hiking …），分类时直接算“其它”，原因里写出它
//
// 声明只往“排除”的方向用：明说是越野或室内的不进路跑分析；没有哪种写法能让一次活动跳过数据检查直接算路跑。

export const RUNNING = 'Running';
export const TRAIL_RUNNING = 'TrailRunning';
export const INDOOR_RUNNING = 'IndoorRunning';

/** 是不是某一种跑步（通用的、越野的、室内的都算）。 */
export function isRunningSport(sport) {
  return sport === RUNNING || sport === TRAIL_RUNNING || sport === INDOOR_RUNNING;
}

/**
 * 把文件里写的运动类型归一（见文件头）：
 *   通用的跑步 → 'Running'；明说越野跑 → 'TrailRunning'；明说跑步机 / 室内 / 虚拟跑 → 'IndoorRunning'；
 *   没写、或者是纯数字 → ''；其它运动原样返回（去掉首尾空白）。
 *
 * 纯数字的类型一律当作“文件没说”。有的软件用数字编码表示运动类型，但同一个数字在各家的意思不一样，
 * 而这里只拿得到 <type> 里的字，不知道文件是谁写的 —— 不能把某个数字认成某一家的“跑步”或“骑行”。
 * 当作没写以后，是不是跑步由步频、速度、跑动占比去判断（classify），和根本没写 <type> 的文件一样对待。
 * 将来要认某一家的编码，得把写文件的软件（GPX 的 creator）一起传进来，并且对照那一家的文档核过才行。
 */
export function normalizeSport(s) {
  const raw = String(s === undefined || s === null ? '' : s).trim();
  if (!raw) return '';
  if (/^\d+$/.test(raw)) return '';
  // 中文：跑步机 / 室内跑 / 虚拟跑；越野跑；其余带“跑”的都是通用的跑步
  if (raw.includes('跑步机')) return INDOOR_RUNNING;
  if (raw.includes('跑')) {
    if (raw.includes('室内') || raw.includes('虚拟')) return INDOOR_RUNNING;
    if (raw.includes('越野')) return TRAIL_RUNNING;
    return RUNNING;
  }
  // TrailRun / trail_running / Trail Running / virtual-run → 按词拆开，有 run、running、jog、jogging 就是跑步
  const words = raw
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);
  const has = (w) => words.includes(w);
  const run = has('run') || has('running') || has('jog') || has('jogging');
  // treadmill 单独出现也算（跑步机上不管跑还是走，都不是路跑）；indoor、virtual 要和“跑”连着才算，
  // 免得把 indoor_cycling、virtual_ride 认成跑步
  if (has('treadmill') || (run && (has('indoor') || has('virtual')))) return INDOOR_RUNNING;
  // trail 也要和“跑”连着：单写 trail 可能是徒步
  if (run && has('trail')) return TRAIL_RUNNING;
  // track_running、street_running、ultra_run 这些没说地形，或者说的就是路面：当通用的跑步，看数据
  if (run) return RUNNING;
  return raw;
}
