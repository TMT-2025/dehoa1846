import { Grade, Chapter, MatrixData, MatrixRow, CognitiveLevel, ExamType, isPeriodicExamGrade10or11 } from '../types/matrix';
import { sortChaptersByCurriculum, sortLessonsByNumber } from '../constants/curriculum';

// Helper: Phân bố đều một số nguyên 'total' vào 'bins' ngăn/nhóm
export const distribute = (total: number, bins: number): number[] => {
  if (bins <= 0) return [];
  const base = Math.floor(total / bins);
  const remainder = total % bins;
  return Array.from({ length: bins }, (_, i) => base + (i < remainder ? 1 : 0));
};

// Helper: Phân bố mức độ nhận thức (Know, Understand, Apply) vào các ngăn dựa trên chỉ tiêu số câu
function distributeCognitiveMulti(
  counts: number[], 
  targetKnow: number, 
  targetUnderstand: number, 
  targetApply: number
): { know: number; understand: number; apply: number }[] {
  const n = counts.length;
  if (n === 0) return [];

  const totalTarget = targetKnow + targetUnderstand + targetApply;
  const cap = [...counts];
  const know = new Array(n).fill(0);
  const understand = new Array(n).fill(0);
  const apply = new Array(n).fill(0);

  // 1. Phân bổ Biết (Know)
  let remainingKnow = targetKnow;
  const idealKnow = counts.map(c => totalTarget > 0 ? (c * targetKnow) / totalTarget : 0);
  for (let i = 0; i < n; i++) {
    const k = Math.min(cap[i], Math.floor(idealKnow[i]));
    know[i] = k;
    remainingKnow -= k;
  }

  const knowRemainders = idealKnow
    .map((ideal, i) => ({ idx: i, rem: ideal - Math.floor(ideal), canAdd: cap[i] > know[i] }))
    .sort((a, b) => b.rem - a.rem);

  for (const item of knowRemainders) {
    if (remainingKnow <= 0) break;
    if (item.canAdd && know[item.idx] < cap[item.idx]) {
      know[item.idx]++;
      remainingKnow--;
    }
  }

  for (let i = 0; i < n && remainingKnow > 0; i++) {
    while (know[i] < cap[i] && remainingKnow > 0) {
      know[i]++;
      remainingKnow--;
    }
  }

  for (let i = 0; i < n; i++) {
    cap[i] -= know[i];
  }

  // 2. Phân bổ Hiểu (Understand)
  let remainingUnderstand = targetUnderstand;
  const idealUnderstand = counts.map(c => totalTarget > 0 ? (c * targetUnderstand) / totalTarget : 0);
  for (let i = 0; i < n; i++) {
    const u = Math.min(cap[i], Math.floor(idealUnderstand[i]));
    understand[i] = u;
    remainingUnderstand -= u;
  }

  const understandRemainders = idealUnderstand
    .map((ideal, i) => ({ idx: i, rem: ideal - Math.floor(ideal), canAdd: cap[i] > understand[i] }))
    .sort((a, b) => b.rem - a.rem);

  for (const item of understandRemainders) {
    if (remainingUnderstand <= 0) break;
    if (item.canAdd && understand[item.idx] < cap[item.idx]) {
      understand[item.idx]++;
      remainingUnderstand--;
    }
  }

  for (let i = 0; i < n && remainingUnderstand > 0; i++) {
    while (understand[i] < cap[i] && remainingUnderstand > 0) {
      understand[i]++;
      remainingUnderstand--;
    }
  }

  for (let i = 0; i < n; i++) {
    cap[i] -= understand[i];
  }

  // 3. Phân bổ Vận dụng (Apply)
  let remainingApply = targetApply;
  for (let i = 0; i < n && remainingApply > 0; i++) {
    const a = Math.min(cap[i], remainingApply);
    apply[i] = a;
    remainingApply -= a;
  }

  return counts.map((_, i) => ({
    know: know[i],
    understand: understand[i],
    apply: apply[i]
  }));
}

export interface ParsedCognitiveRatio {
  knowPct: number;
  understandPct: number;
  applyPct: number;
  knowPts: number;
  understandPts: number;
  applyPts: number;
}

/**
 * Phân tích và trích xuất tỉ lệ % số điểm mà người dùng nhập trong "Ghi chú yêu cầu bổ sung"
 * Hỗ trợ các định dạng:
 * - "Biết 40%, Hiểu 30%, Vận dụng 30%"
 * - "Tỉ lệ điểm: Biết 50%, Hiểu 30%, Vận dụng 20%"
 * - "Tỉ lệ 4:3:3", "Tỉ lệ 5:3:2", "4:3:3", "50:30:20"
 * - "Biết 4 điểm, Hiểu 3 điểm, Vận dụng 3 điểm" hoặc "Biết 4đ, Hiểu 3đ, Vận dụng 3đ"
 */
export function parseCognitiveRatioFromExtraReq(extraReq?: string): ParsedCognitiveRatio | null {
  if (!extraReq || !extraReq.trim()) return null;
  const text = extraReq.trim();

  // Pattern 1: Tìm rõ ràng từ khóa "Biết"/"Nhận biết", "Hiểu"/"Thông hiểu", "Vận dụng" với số kèm theo
  const knowMatch = text.match(/(?:nhận\s*)?biết\s*[:\s=]*(\d+(?:[.,]\d+)?)\s*(?:%|đ|điểm)?/i) ||
                    text.match(/(\d+(?:[.,]\d+)?)\s*(?:%|đ|điểm)?\s*(?:nhận\s*)?biết/i);
  const understandMatch = text.match(/(?:thông\s*)?hiểu\s*[:\s=]*(\d+(?:[.,]\d+)?)\s*(?:%|đ|điểm)?/i) ||
                          text.match(/(\d+(?:[.,]\d+)?)\s*(?:%|đ|điểm)?\s*(?:thông\s*)?hiểu/i);
  const applyMatch = text.match(/vận\s*dụng\s*[:\s=]*(\d+(?:[.,]\d+)?)\s*(?:%|đ|điểm)?/i) ||
                     text.match(/(\d+(?:[.,]\d+)?)\s*(?:%|đ|điểm)?\s*vận\s*dụng/i);

  if (knowMatch && understandMatch && applyMatch) {
    const k = parseFloat(knowMatch[1].replace(',', '.'));
    const u = parseFloat(understandMatch[1].replace(',', '.'));
    const a = parseFloat(applyMatch[1].replace(',', '.'));
    const sum = k + u + a;

    if (sum > 0) {
      const knowPts = Math.round(((k / sum) * 10.0) * 100) / 100;
      const understandPts = Math.round(((u / sum) * 10.0) * 100) / 100;
      const applyPts = Math.round((10.0 - knowPts - understandPts) * 100) / 100;

      const knowPct = Math.round((k / sum) * 100);
      const understandPct = Math.round((u / sum) * 100);
      const applyPct = 100 - knowPct - understandPct;

      return {
        knowPct,
        understandPct,
        applyPct,
        knowPts,
        understandPts,
        applyPts
      };
    }
  }

  // Pattern 2: Dạng tỉ lệ 3 số ngăn cách bởi dấu : hoặc - hoặc / hoặc khoảng trắng/phẩy (VD: 4:3:3, 5:3:2, 40-30-30, 40% - 30% - 30%)
  const ratioMatch = text.match(/(?:tỉ\s*lệ|tỉ\s*lệ\s*điểm|tỉ\s*lệ\s*%|tỷ\s*lệ)?[:\s]*(\d+)\s*(?:%|đ)?\s*[:\/\-,\s]+\s*(\d+)\s*(?:%|đ)?\s*[:\/\-,\s]+\s*(\d+)\s*(?:%|đ)?/i);
  if (ratioMatch) {
    const k = parseFloat(ratioMatch[1]);
    const u = parseFloat(ratioMatch[2]);
    const a = parseFloat(ratioMatch[3]);
    const sum = k + u + a;

    if (sum > 0) {
      const knowPts = Math.round(((k / sum) * 10.0) * 100) / 100;
      const understandPts = Math.round(((u / sum) * 10.0) * 100) / 100;
      const applyPts = Math.round((10.0 - knowPts - understandPts) * 100) / 100;

      const knowPct = Math.round((k / sum) * 100);
      const understandPct = Math.round((u / sum) * 100);
      const applyPct = 100 - knowPct - understandPct;

      return {
        knowPct,
        understandPct,
        applyPct,
        knowPts,
        understandPts,
        applyPts
      };
    }
  }

  return null;
}

/**
 * Tìm phân bổ lệnh hỏi tối ưu cho lớp 10, 11 định kì (27 lệnh, 10.0 điểm) để đạt đúng số điểm mục tiêu
 */
function solveCognitiveDistribution1011(targetK_pts: number, targetU_pts: number, targetA_pts: number) {
  let best = {
    p1: { know: 8, understand: 4, apply: 0 },
    p2PerQuestion: { know: 2, understand: 2, apply: 0 },
    p3: { know: 0, understand: 0, apply: 4 },
    p4: { know: 1, understand: 1, apply: 1 }
  };
  let minDiff = 999999;

  // P4 có 3 câu tự luận (mỗi câu 1.0 điểm) = 3.0 điểm
  for (let k4 = 0; k4 <= 3; k4++) {
    for (let u4 = 0; u4 <= 3 - k4; u4++) {
      const a4 = 3 - k4 - u4;

      // P2 có 2 câu, mỗi câu 4 lệnh (mỗi lệnh 0.25đ) = 8 lệnh = 2.0 điểm
      for (let k2q = 0; k2q <= 4; k2q++) {
        for (let u2q = 0; u2q <= 4 - k2q; u2q++) {
          const a2q = 4 - k2q - u2q;
          const k2 = k2q * 2;
          const u2 = u2q * 2;
          const a2 = a2q * 2;

          // P3 có 4 lệnh trả lời ngắn (mỗi lệnh 0.5 điểm) = 2.0 điểm
          for (let k3 = 0; k3 <= 2; k3++) {
            for (let u3 = 0; u3 <= 4 - k3; u3++) {
              const a3 = 4 - k3 - u3;

              const otherK_pts = (k2 * 0.25) + (k3 * 0.5) + (k4 * 1.0);
              const otherU_pts = (u2 * 0.25) + (u3 * 0.5) + (u4 * 1.0);
              const otherA_pts = (a2 * 0.25) + (a3 * 0.5) + (a4 * 1.0);

              const remK_pts = targetK_pts - otherK_pts;
              const remU_pts = targetU_pts - otherU_pts;
              const remA_pts = targetA_pts - otherA_pts;

              const k1 = Math.round(remK_pts / 0.25);
              const u1 = Math.round(remU_pts / 0.25);
              const a1 = Math.round(remA_pts / 0.25);

              if (k1 >= 0 && u1 >= 0 && a1 >= 0 && (k1 + u1 + a1 === 12)) {
                const actK = otherK_pts + k1 * 0.25;
                const actU = otherU_pts + u1 * 0.25;
                const actA = otherA_pts + a1 * 0.25;
                const diff = Math.abs(actK - targetK_pts) + Math.abs(actU - targetU_pts) + Math.abs(actA - targetA_pts);

                // Ưu tiên sư phạm: P4 có Vận dụng, P3 nghiêng Vận dụng, P2 cân bằng
                let pScore = 0;
                if (a4 === 0) pScore += 10;
                if (k3 > 0) pScore += k3 * 5;
                if (k2q === 2 && u2q === 2 && a2q === 0) pScore -= 2;
                else if (k2q === 1 && u2q === 2 && a2q === 1) pScore -= 1;

                const score = diff * 1000 + pScore;

                if (score < minDiff) {
                  minDiff = score;
                  best = {
                    p1: { know: k1, understand: u1, apply: a1 },
                    p2PerQuestion: { know: k2q, understand: u2q, apply: a2q },
                    p3: { know: k3, understand: u3, apply: a3 },
                    p4: { know: k4, understand: u4, apply: a4 }
                  };
                  if (diff < 0.0001 && pScore <= 0) return best;
                }
              }
            }
          }
        }
      }
    }
  }
  return best;
}

/**
 * Tìm phân bổ lệnh hỏi tối ưu cho lớp 12 / đề 40 lệnh (40 lệnh, 10.0 điểm) để đạt đúng số điểm mục tiêu
 */
function solveCognitiveDistribution12(targetK_pts: number, targetU_pts: number, targetA_pts: number) {
  let best = {
    p1: { know: 12, understand: 4, apply: 2 },
    p2PerQuestion: { know: 1, understand: 2, apply: 1 },
    p3: { know: 0, understand: 0, apply: 6 }
  };
  let minDiff = 999999;

  // P2: 4 câu, mỗi câu 4 lệnh = 16 lệnh (mỗi lệnh 0.25đ) = 4.0 điểm
  for (let k2q = 0; k2q <= 4; k2q++) {
    for (let u2q = 0; u2q <= 4 - k2q; u2q++) {
      const a2q = 4 - k2q - u2q;
      const k2 = k2q * 4;
      const u2 = u2q * 4;
      const a2 = a2q * 4;

      // P3: 6 lệnh trả lời ngắn (mỗi lệnh 0.25đ) = 1.5 điểm
      for (let k3 = 0; k3 <= 2; k3++) {
        for (let u3 = 0; u3 <= 6 - k3; u3++) {
          const a3 = 6 - k3 - u3;

          const otherK_pts = (k2 * 0.25) + (k3 * 0.25);
          const otherU_pts = (u2 * 0.25) + (u3 * 0.25);
          const otherA_pts = (a2 * 0.25) + (a3 * 0.25);

          const remK_pts = targetK_pts - otherK_pts;
          const remU_pts = targetU_pts - otherU_pts;
          const remA_pts = targetA_pts - otherA_pts;

          const k1 = Math.round(remK_pts / 0.25);
          const u1 = Math.round(remU_pts / 0.25);
          const a1 = Math.round(remA_pts / 0.25);

          if (k1 >= 0 && u1 >= 0 && a1 >= 0 && (k1 + u1 + a1 === 18)) {
            const actK = otherK_pts + k1 * 0.25;
            const actU = otherU_pts + u1 * 0.25;
            const actA = otherA_pts + a1 * 0.25;
            const diff = Math.abs(actK - targetK_pts) + Math.abs(actU - targetU_pts) + Math.abs(actA - targetA_pts);

            let pScore = 0;
            if (k3 > 0) pScore += k3 * 5;
            if (k2q === 1 && u2q === 2 && a2q === 1) pScore -= 3;
            else if (k2q === 2 && u2q === 2 && a2q === 0) pScore -= 2;

            const score = diff * 1000 + pScore;

            if (score < minDiff) {
              minDiff = score;
              best = {
                p1: { know: k1, understand: u1, apply: a1 },
                p2PerQuestion: { know: k2q, understand: u2q, apply: a2q },
                p3: { know: k3, understand: u3, apply: a3 }
              };
              if (diff < 0.0001 && pScore < 0) return best;
            }
          }
        }
      }
    }
  }
  return best;
}

/**
 * Tạo tất cả phân hoạch số nguyên không âm của 'total' thành 'bins' phần tử, mỗi phần tử <= maxPerBin
 */
function getIntegerPartitions(total: number, bins: number, maxPerBin: number = total): number[][] {
  const results: number[][] = [];
  function backtrack(remaining: number, binIdx: number, current: number[]) {
    if (binIdx === bins - 1) {
      if (remaining >= 0 && remaining <= maxPerBin) {
        results.push([...current, remaining]);
      }
      return;
    }
    const maxVal = Math.min(remaining, maxPerBin);
    for (let val = 0; val <= maxVal; val++) {
      current.push(val);
      backtrack(remaining - val, binIdx + 1, current);
      current.pop();
    }
  }
  backtrack(total, 0, []);
  return results;
}

/**
 * Trích xuất mục tiêu điểm số từng chương từ "Ghi chú yêu cầu bổ sung"
 */
export function parseChapterPointsFromExtraReq(
  extraReq: string | undefined, 
  chapters: Chapter[]
): number[] | null {
  if (!extraReq || !extraReq.trim() || !chapters || chapters.length === 0) return null;
  const str = extraReq.trim();

  const numChapters = chapters.length;
  const parsedPoints: (number | null)[] = new Array(numChapters).fill(null);

  chapters.forEach((chap, cIdx) => {
    const chapNumMatch = chap.name.match(/(?:chương|chủ\s*đề|bài)\s*(\d+)/i);
    const chapNum = chapNumMatch ? parseInt(chapNumMatch[1], 10) : (cIdx + 1);

    const patterns = [
      new RegExp(`(?:chương|chủ\\s*đề|bài)\\s*${chapNum}[^0-9\\n\\r]{0,100}?(?:là|đạt|chiếm|:)?\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:đ|điểm|%)`, 'i'),
      new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(?:đ|điểm|%)[^0-9\\n\\r]{0,40}?(?:cho|ở|tại)?\\s*(?:chương|chủ\\s*đề|bài)\\s*${chapNum}`, 'i'),
    ];

    for (const pat of patterns) {
      const m = str.match(pat);
      if (m) {
        parsedPoints[cIdx] = parseFloat(m[1].replace(',', '.'));
        break;
      }
    }

    if (parsedPoints[cIdx] === null) {
      const cleanName = chap.name.replace(/^(?:chương|chủ\s*đề|bài)\s*\d+[\s:.-]*/i, '').trim();
      const firstWords = cleanName.split(/[\s,.-]+/).filter(w => w.length > 2).slice(0, 3).join('\\s+');
      if (firstWords) {
        const namePat = new RegExp(`${firstWords}[^0-9\\n\\r]{0,50}?(?:là|đạt|chiếm|:)?\\s*(\\d+(?:[.,]\\d+)?)\\s*(?:đ|điểm|%)`, 'i');
        const mName = str.match(namePat);
        if (mName) {
          parsedPoints[cIdx] = parseFloat(mName[1].replace(',', '.'));
        }
      }
    }
  });

  const assignedCount = parsedPoints.filter(p => p !== null).length;
  if (assignedCount === 0) return null;

  const values = parsedPoints.map(p => p ?? 0);
  const sumVal = values.reduce((a, b) => a + b, 0);

  if (sumVal > 0) {
    if (Math.abs(sumVal - 10.0) < 0.2) {
      return values.map(v => Math.round(v * 4) / 4);
    }
    if (Math.abs(sumVal - 100) < 1.0) {
      return values.map(v => Math.round(((v / 100) * 10.0) * 4) / 4);
    }
    return values.map(v => Math.round(((v / sumVal) * 10.0) * 4) / 4);
  }

  return null;
}

interface ChapterAllocation {
  p1Counts: number[];
  p2Counts: number[];
  p3Counts: number[];
  p4Counts: number[];
}

function solveChapterQuestionAllocation(
  targetPts: number[],
  numActiveChapters: number,
  targetP1: number,
  targetP2: number,
  targetP3: number,
  targetP4: number,
  p3Unit: number
): ChapterAllocation {
  const M = numActiveChapters;
  const p4Partitions = targetP4 > 0 ? getIntegerPartitions(targetP4, M, Math.max(1, Math.ceil(targetP4 / 2))) : [new Array(M).fill(0)];
  const p2Partitions = targetP2 > 0 ? getIntegerPartitions(targetP2, M, Math.max(1, Math.ceil(targetP2 / 2))) : [new Array(M).fill(0)];
  const p3Partitions = targetP3 > 0 ? getIntegerPartitions(targetP3, M, targetP3) : [new Array(M).fill(0)];

  let bestAlloc: ChapterAllocation | null = null;
  let minDiff = 999999;

  for (const p4 of p4Partitions) {
    for (const p2 of p2Partitions) {
      for (const p3 of p3Partitions) {
        let isValid = true;
        let p1Sum = 0;
        const p1: number[] = [];
        let totalDiff = 0;

        for (let i = 0; i < M; i++) {
          const ptsWithoutP1 = (p2[i] * 1.0) + (p3[i] * p3Unit) + (p4[i] * 1.0);
          const remPts = targetPts[i] - ptsWithoutP1;
          const p1Count = Math.round(remPts / 0.25);

          if (p1Count < 0) {
            isValid = false;
            break;
          }
          const actualPts = ptsWithoutP1 + p1Count * 0.25;
          totalDiff += Math.abs(actualPts - targetPts[i]);
          p1.push(p1Count);
          p1Sum += p1Count;
        }

        if (isValid && p1Sum === targetP1) {
          let penalty = 0;
          for (let i = 0; i < M; i++) {
            if (p4[i] > 1) penalty += 15;
            if (p2[i] > 1 && M >= 2) penalty += 10;
            if (p1[i] === 0 && targetPts[i] >= 1.5) penalty += 8;
            if (p3[i] > 2) penalty += 3;
          }

          const score = totalDiff * 1000 + penalty;
          if (score < minDiff) {
            minDiff = score;
            bestAlloc = {
              p1Counts: p1,
              p2Counts: p2,
              p3Counts: p3,
              p4Counts: p4
            };
            if (totalDiff < 0.0001 && penalty === 0) {
              return bestAlloc;
            }
          }
        }
      }
    }
  }

  if (bestAlloc) return bestAlloc;

  return {
    p1Counts: distribute(targetP1, M),
    p2Counts: distribute(targetP2, M),
    p3Counts: distribute(targetP3, M),
    p4Counts: distribute(targetP4, M)
  };
}

export const generateMatrix = (
  grade: Grade, 
  chapters: Chapter[], 
  examType: ExamType, 
  extraReq?: string
): MatrixData => {
  // Kiểm tra định dạng: Lớp 10, 11 kiểm tra định kì (giữa và cuối học kì) theo DINH DANG DE LOP 10-LOP11.docx
  const isPeriodic1011 = isPeriodicExamGrade10or11(grade, examType);

  // Phân tích tỉ lệ % số điểm mong muốn từ "Ghi chú yêu cầu bổ sung" (mặc định: Biết 40% (4.0đ), Hiểu 30% (3.0đ), Vận dụng 30% (3.0đ))
  const customRatio = parseCognitiveRatioFromExtraReq(extraReq);
  const targetKnowPts = customRatio ? customRatio.knowPts : 4.0;
  const targetUnderstandPts = customRatio ? customRatio.understandPts : 3.0;
  const targetApplyPts = customRatio ? customRatio.applyPts : 3.0;

  // Tính toán phân bổ số câu, mức độ nhận thức chuẩn xác theo % số điểm yêu cầu
  const config1011 = isPeriodic1011 ? solveCognitiveDistribution1011(targetKnowPts, targetUnderstandPts, targetApplyPts) : null;
  const config12 = !isPeriodic1011 ? solveCognitiveDistribution12(targetKnowPts, targetUnderstandPts, targetApplyPts) : null;

  const targetP1 = isPeriodic1011 ? 12 : 18;
  const targetP2Hosts = isPeriodic1011 ? 2 : 4;
  const targetP3 = isPeriodic1011 ? 4 : 6;
  const targetP4 = isPeriodic1011 ? 3 : 0;
  const targetTotalCommands = isPeriodic1011 ? 27 : 40;

  // Cấu trúc cho mỗi câu Phần II
  const p2PerQuestion: CognitiveLevel = isPeriodic1011 
    ? (config1011?.p2PerQuestion || { know: 2, understand: 2, apply: 0 })
    : (config12?.p2PerQuestion || { know: 1, understand: 2, apply: 1 });

  // Sắp xếp các chương và các bài học trong từng chương theo đúng thứ tự chuẩn SGK
  const sortedChapters = sortChaptersByCurriculum(chapters, grade);
  const numChapters = sortedChapters.length;

  if (numChapters === 0) {
    const emptyP1 = isPeriodic1011 ? config1011!.p1 : config12!.p1;
    const emptyP2 = isPeriodic1011 
      ? { know: p2PerQuestion.know * 2, understand: p2PerQuestion.understand * 2, apply: p2PerQuestion.apply * 2 }
      : { know: p2PerQuestion.know * 4, understand: p2PerQuestion.understand * 4, apply: p2PerQuestion.apply * 4 };
    const emptyP3 = isPeriodic1011 ? config1011!.p3 : config12!.p3;
    const emptyP4 = isPeriodic1011 ? config1011!.p4 : undefined;

    return {
      grade,
      examType,
      chapters: [],
      extraRequirements: extraReq,
      rows: [],
      totals: isPeriodic1011 ? {
        part1: emptyP1,
        part2: emptyP2,
        part3: emptyP3,
        part4: emptyP4,
        grandTotal: 27,
        ratio: {
          know: emptyP1.know + emptyP2.know + (emptyP4?.know || 0),
          understand: emptyP1.understand + emptyP2.understand + (emptyP4?.understand || 0),
          apply: emptyP1.apply + emptyP2.apply + emptyP3.apply + (emptyP4?.apply || 0)
        },
        hasEssay: true
      } : {
        part1: emptyP1,
        part2: emptyP2,
        part3: emptyP3,
        grandTotal: 40,
        ratio: {
          know: emptyP1.know + emptyP2.know,
          understand: emptyP1.understand + emptyP2.understand,
          apply: emptyP1.apply + emptyP2.apply + emptyP3.apply
        },
        hasEssay: false
      }
    };
  }

  // 1. Thu thập tất cả các đề mục của từng chương
  type SubItemInfo = {
    chapterId: string;
    chapterName: string;
    chapterIndex: number;
    lessonId: string;
    lessonName: string;
    detailName: string;
    isP2Host: boolean;
  };

  const chapterSubItems: SubItemInfo[][] = [];

  sortedChapters.forEach((c, cIdx) => {
    const subsInChapter: SubItemInfo[] = [];
    const sortedLessons = sortLessonsByNumber(c.lessons);
    sortedLessons.forEach(l => {
      // Chỉ lấy các mục chi tiết nội dung mà người dùng thực sự chọn
      // Nếu bài học không có mục nào được chọn (người dùng đã xóa hoặc bỏ chọn hết) thì bỏ qua bài này, KHÔNG đưa vào ma trận
      if (!l.subItems || l.subItems.length === 0) return;
      l.subItems.forEach(s => {
        const isP2Host = l.part2Hosts?.includes(s) || false;
        subsInChapter.push({
          chapterId: c.id,
          chapterName: c.name,
          chapterIndex: cIdx,
          lessonId: l.id,
          lessonName: l.name,
          detailName: s,
          isP2Host
        });
      });
    });
    chapterSubItems.push(subsInChapter);
  });

  // Lọc danh sách các chương thực sự có mục nội dung được chọn để kiểm tra
  const activeChapterIndices = chapterSubItems
    .map((items, idx) => items.length > 0 ? idx : -1)
    .filter(idx => idx !== -1);
  const numActiveChapters = activeChapterIndices.length;

  if (numActiveChapters === 0) {
    return {
      grade,
      examType,
      chapters: sortedChapters,
      extraRequirements: extraReq,
      rows: [],
      totals: isPeriodic1011 ? {
        part1: { know: 8, understand: 4, apply: 0 },
        part2: { know: 4, understand: 4, apply: 0 },
        part3: { know: 0, understand: 0, apply: 4 },
        part4: { know: 1, understand: 1, apply: 1 },
        grandTotal: 27,
        ratio: { know: 13, understand: 9, apply: 5 },
        hasEssay: true
      } : {
        part1: { know: 12, understand: 4, apply: 2 },
        part2: { know: 4, understand: 8, apply: 4 },
        part3: { know: 0, understand: 0, apply: 6 },
        grandTotal: 40,
        ratio: { know: 16, understand: 12, apply: 12 },
        hasEssay: false
      }
    };
  }

  const p3Unit = isPeriodic1011 ? 0.5 : 0.25;

  // 2. Phân tích yêu cầu số điểm / tỉ lệ điểm cho từng chương từ "Ghi chú yêu cầu bổ sung"
  const rawChapterPoints = parseChapterPointsFromExtraReq(extraReq, sortedChapters);
  
  let activeChapterTargetPts: number[] = [];
  if (rawChapterPoints && rawChapterPoints.length === numChapters) {
    activeChapterTargetPts = activeChapterIndices.map(cIdx => rawChapterPoints[cIdx]);
    const sumActivePts = activeChapterTargetPts.reduce((a, b) => a + b, 0);
    if (sumActivePts > 0 && Math.abs(sumActivePts - 10.0) < 0.2) {
      activeChapterTargetPts = activeChapterTargetPts.map(p => Math.round(p * 4) / 4);
    } else if (sumActivePts > 0) {
      activeChapterTargetPts = activeChapterTargetPts.map(p => Math.round(((p / sumActivePts) * 10.0) * 4) / 4);
    }
  } else {
    // Mặc định chia đều 10 điểm cho các chương active
    activeChapterTargetPts = distribute(100, numActiveChapters).map(v => v / 10);
  }

  // Giải phân bổ số câu các phần (P1, P2, P3, P4) cho từng chương để điểm từng chương khớp 100% mục tiêu
  const chapterAlloc = solveChapterQuestionAllocation(
    activeChapterTargetPts,
    numActiveChapters,
    targetP1,
    targetP2Hosts,
    targetP3,
    targetP4,
    p3Unit
  );

  // 3. Cập nhật bối cảnh Phần II (P2 hosts) theo đúng số lượng solver phân bổ cho từng chương
  activeChapterIndices.forEach((cIdx, aIdx) => {
    const desiredP2 = chapterAlloc.p2Counts[aIdx];
    const items = chapterSubItems[cIdx];
    let currentInChapter = items.filter(it => it.isP2Host).length;

    if (currentInChapter < desiredP2) {
      let needed = desiredP2 - currentInChapter;
      const lessonIds = Array.from(new Set(items.map(it => it.lessonId)));
      for (const lId of lessonIds) {
        if (needed <= 0) break;
        const candidate = items.find(it => it.lessonId === lId && !it.isP2Host);
        if (candidate) {
          candidate.isP2Host = true;
          needed--;
        }
      }
      for (let it of items) {
        if (!it.isP2Host && needed > 0) {
          it.isP2Host = true;
          needed--;
        }
      }
    } else if (currentInChapter > desiredP2) {
      let excess = currentInChapter - desiredP2;
      for (let i = items.length - 1; i >= 0 && excess > 0; i--) {
        if (items[i].isP2Host) {
          items[i].isP2Host = false;
          excess--;
        }
      }
    }
  });

  // Số lượng câu hỏi Part 1, Part 3, Part 4 cho từng chương
  const p1CountPerChapter = new Array(numChapters).fill(0);
  const p3CountPerChapter = new Array(numChapters).fill(0);
  const p4CountPerChapter = new Array(numChapters).fill(0);

  activeChapterIndices.forEach((cIdx, aIdx) => {
    p1CountPerChapter[cIdx] = chapterAlloc.p1Counts[aIdx];
    p3CountPerChapter[cIdx] = chapterAlloc.p3Counts[aIdx];
    p4CountPerChapter[cIdx] = chapterAlloc.p4Counts[aIdx];
  });

  // Phân bổ mức độ nhận thức (Biết - Hiểu - Vận dụng) cho Part 3, Part 4, Part 1
  const targetP3Cog = isPeriodic1011 
    ? (config1011?.p3 || { know: 0, understand: 0, apply: 4 }) 
    : (config12?.p3 || { know: 0, understand: 0, apply: 6 });
  const activeP3Counts = activeChapterIndices.map(cIdx => p3CountPerChapter[cIdx]);
  const activeP3Cog = distributeCognitiveMulti(activeP3Counts, targetP3Cog.know, targetP3Cog.understand, targetP3Cog.apply);
  const p3CognitivePerChapter: { know: number; understand: number; apply: number }[] = new Array(numChapters).fill(null).map(() => ({ know: 0, understand: 0, apply: 0 }));
  activeChapterIndices.forEach((cIdx, aIdx) => {
    p3CognitivePerChapter[cIdx] = activeP3Cog[aIdx];
  });

  const targetP4Cog = isPeriodic1011 
    ? (config1011?.p4 || { know: 1, understand: 1, apply: 1 }) 
    : { know: 0, understand: 0, apply: 0 };
  const activeP4Counts = activeChapterIndices.map(cIdx => p4CountPerChapter[cIdx]);
  const activeP4Cog = distributeCognitiveMulti(activeP4Counts, targetP4Cog.know, targetP4Cog.understand, targetP4Cog.apply);
  const p4CognitivePerChapter: { know: number; understand: number; apply: number }[] = new Array(numChapters).fill(null).map(() => ({ know: 0, understand: 0, apply: 0 }));
  activeChapterIndices.forEach((cIdx, aIdx) => {
    p4CognitivePerChapter[cIdx] = activeP4Cog[aIdx];
  });

  const targetP1Cog = isPeriodic1011 
    ? (config1011?.p1 || { know: 8, understand: 4, apply: 0 })
    : (config12?.p1 || { know: 12, understand: 4, apply: 2 });
  const activeP1Counts = activeChapterIndices.map(cIdx => p1CountPerChapter[cIdx]);
  const activeP1Cog = distributeCognitiveMulti(activeP1Counts, targetP1Cog.know, targetP1Cog.understand, targetP1Cog.apply);
  const p1CognitivePerChapter: { know: number; understand: number; apply: number }[] = new Array(numChapters).fill(null).map(() => ({ know: 0, understand: 0, apply: 0 }));
  activeChapterIndices.forEach((cIdx, aIdx) => {
    p1CognitivePerChapter[cIdx] = activeP1Cog[aIdx];
  });

  // 5. Sinh từng dòng ma trận (MatrixRow) theo từng chương
  const rows: MatrixRow[] = [];

  sortedChapters.forEach((chapter, cIdx) => {
    const items = chapterSubItems[cIdx];
    if (items.length === 0) return;

    const p1Cog = p1CognitivePerChapter[cIdx] || { know: 0, understand: 0, apply: 0 };
    const p3Cog = p3CognitivePerChapter[cIdx] || { know: 0, understand: 0, apply: 0 };
    const p3Count = p3CountPerChapter[cIdx] || 0;
    const p4Cog = p4CognitivePerChapter[cIdx] || { know: 0, understand: 0, apply: 0 };

    const N = items.length;

    // Thu thập tất cả các question tokens cần phân bổ trong chương này
    interface QuestionToken {
      part: 'part1' | 'part3' | 'part4';
      level: 'know' | 'understand' | 'apply';
    }

    const tokens: QuestionToken[] = [];

    // Part 1
    for (let i = 0; i < p1Cog.know; i++) tokens.push({ part: 'part1', level: 'know' });
    for (let i = 0; i < p1Cog.understand; i++) tokens.push({ part: 'part1', level: 'understand' });
    for (let i = 0; i < p1Cog.apply; i++) tokens.push({ part: 'part1', level: 'apply' });

    // Part 3
    for (let i = 0; i < p3Cog.know; i++) tokens.push({ part: 'part3', level: 'know' });
    for (let i = 0; i < p3Cog.understand; i++) tokens.push({ part: 'part3', level: 'understand' });
    for (let i = 0; i < (p3Cog.apply || (p3Count - p3Cog.know - p3Cog.understand)); i++) tokens.push({ part: 'part3', level: 'apply' });

    // Part 4 (Tự luận - nếu có)
    if (isPeriodic1011 && p4Cog) {
      for (let i = 0; i < (p4Cog.know || 0); i++) tokens.push({ part: 'part4', level: 'know' });
      for (let i = 0; i < (p4Cog.understand || 0); i++) tokens.push({ part: 'part4', level: 'understand' });
      for (let i = 0; i < (p4Cog.apply || 0); i++) tokens.push({ part: 'part4', level: 'apply' });
    }

    // Sắp xếp tokens theo mức độ nhận thức: Biết -> Hiểu -> Vận dụng
    // Giúp các mục đầu (thường là lý thuyết/khái niệm) nhận câu Biết, các mục sau nhận câu Hiểu/Vận dụng
    const levelOrder: Record<string, number> = { know: 1, understand: 2, apply: 3 };
    const partOrder: Record<string, number> = { part1: 1, part4: 2, part3: 3 };
    tokens.sort((a, b) => {
      if (levelOrder[a.level] !== levelOrder[b.level]) {
        return levelOrder[a.level] - levelOrder[b.level];
      }
      return (partOrder[a.part] || 9) - (partOrder[b.part] || 9);
    });

    const nonP2Indices = items.map((it, idx) => !it.isP2Host ? idx : -1).filter(idx => idx !== -1);

    // Xác định số lượng token mỗi mục nhận được (targetTokens)
    // Quy tắc: 
    // - Tất cả các mục chi tiết nội dung trong chương đều phải có câu hỏi.
    // - Chỉ khi số mục chi tiết nội dung > số câu hỏi trong chương thì khi đó mới có mục không có câu hỏi.
    // - Không dồn nhiều câu vào các mục đầu tiên khiến các mục bên dưới bị bỏ trống.
    const targetTokens = new Array(N).fill(0);

    if (nonP2Indices.length === 0) {
      // Trường hợp toàn bộ các mục đều là P2 host
      const dist = distribute(tokens.length, N);
      for (let i = 0; i < N; i++) {
        targetTokens[i] = dist[i];
      }
    } else if (tokens.length >= nonP2Indices.length) {
      // Số token >= số mục non-P2: MỌI mục non-P2 đều được nhận ít nhất 1 câu hỏi
      nonP2Indices.forEach(idx => {
        targetTokens[idx] = 1;
      });
      let remainingT = tokens.length - nonP2Indices.length;

      // Phân bổ đều các câu còn lại cho các mục non-P2 trước
      if (remainingT > 0) {
        const extraForNonP2 = Math.min(remainingT, nonP2Indices.length);
        const distExtra = distribute(extraForNonP2, nonP2Indices.length);
        nonP2Indices.forEach((idx, i) => {
          targetTokens[idx] += distExtra[i];
        });
        remainingT -= extraForNonP2;
      }

      // Nếu vẫn còn câu dư nữa, phân bổ đều cho tất cả N mục trong chương
      if (remainingT > 0) {
        const distAll = distribute(remainingT, N);
        for (let i = 0; i < N; i++) {
          targetTokens[i] += distAll[i];
        }
      }
    } else {
      // Số token < số mục non-P2 (chỉ xảy ra khi Mục chi tiết nội dung > số câu hỏi)
      // Trải đều các câu cho các mục non-P2 khác nhau để không có mục nào bị 2 câu trong khi mục khác 0 câu
      const M = nonP2Indices.length;
      const T = tokens.length;
      for (let k = 0; k < T; k++) {
        const chosenInNonP2 = Math.floor((k * M) / T);
        const realIdx = nonP2Indices[chosenInNonP2];
        targetTokens[realIdx] = 1;
      }
    }

    // Phân bổ các tokens theo targetTokens vào từng dòng
    let tokenIdx = 0;
    const assignedTokensPerItem: QuestionToken[][] = Array.from({ length: N }, () => []);

    for (let i = 0; i < N; i++) {
      const count = targetTokens[i];
      for (let c = 0; c < count; c++) {
        if (tokenIdx < tokens.length) {
          assignedTokensPerItem[i].push(tokens[tokenIdx++]);
        }
      }
    }

    items.forEach((item, itemIdx) => {
      let rowP1 = { know: 0, understand: 0, apply: 0 };
      let rowP2 = { know: 0, understand: 0, apply: 0 };
      let rowP3 = { know: 0, understand: 0, apply: 0 };
      let rowP4: CognitiveLevel | undefined = isPeriodic1011 ? { know: 0, understand: 0, apply: 0 } : undefined;

      if (item.isP2Host) {
        // Mỗi bối cảnh P.II nhận đúng cấu trúc chuẩn
        rowP2 = { ...p2PerQuestion };
      }

      const itemTokens = assignedTokensPerItem[itemIdx] || [];
      itemTokens.forEach(token => {
        if (token.part === 'part1') {
          rowP1[token.level]++;
        } else if (token.part === 'part3') {
          rowP3[token.level]++;
        } else if (token.part === 'part4' && rowP4) {
          rowP4[token.level]++;
        }
      });

      const lessonRows = items.filter(s => s.lessonId === item.lessonId);
      const itemIdxInLesson = lessonRows.indexOf(item);

      const totalCommands = (rowP1.know + rowP1.understand + rowP1.apply) +
                            (rowP2.know + rowP2.understand + rowP2.apply) +
                            (rowP3.apply) +
                            ((rowP4?.know || 0) + (rowP4?.understand || 0) + (rowP4?.apply || 0));

      rows.push({
        content: item.chapterName,
        lessonName: item.lessonName,
        detailName: item.detailName,
        isFirstInLesson: itemIdxInLesson === 0,
        isLastInLesson: itemIdxInLesson === lessonRows.length - 1,
        lessonRowCount: lessonRows.length,
        part1: rowP1,
        part2: rowP2,
        part3: rowP3,
        part4: rowP4,
        total: totalCommands
      });
    });
  });

  // 6. Tính tổng kiểm tra
  const sumP1 = rows.reduce((acc, r) => ({
    know: acc.know + r.part1.know,
    understand: acc.understand + r.part1.understand,
    apply: acc.apply + r.part1.apply
  }), { know: 0, understand: 0, apply: 0 });

  const sumP2 = rows.reduce((acc, r) => ({
    know: acc.know + r.part2.know,
    understand: acc.understand + r.part2.understand,
    apply: acc.apply + r.part2.apply
  }), { know: 0, understand: 0, apply: 0 });

  const sumP3 = rows.reduce((acc, r) => ({
    know: acc.know + r.part3.know,
    understand: acc.understand + r.part3.understand,
    apply: acc.apply + r.part3.apply
  }), { know: 0, understand: 0, apply: 0 });

  const sumP4 = isPeriodic1011 ? rows.reduce((acc, r) => ({
    know: acc.know + (r.part4?.know || 0),
    understand: acc.understand + (r.part4?.understand || 0),
    apply: acc.apply + (r.part4?.apply || 0)
  }), { know: 0, understand: 0, apply: 0 }) : undefined;

  const grandTotal = (sumP1.know + sumP1.understand + sumP1.apply) +
                     (sumP2.know + sumP2.understand + sumP2.apply) +
                     (sumP3.know + sumP3.understand + sumP3.apply) +
                     ((sumP4?.know || 0) + (sumP4?.understand || 0) + (sumP4?.apply || 0));

  return {
    grade,
    examType,
    chapters: sortedChapters,
    extraRequirements: extraReq,
    rows,
    totals: {
      part1: sumP1,
      part2: sumP2,
      part3: sumP3,
      part4: sumP4,
      grandTotal,
      ratio: {
        know: sumP1.know + sumP2.know + sumP3.know + (sumP4?.know || 0),
        understand: sumP1.understand + sumP2.understand + sumP3.understand + (sumP4?.understand || 0),
        apply: sumP1.apply + sumP2.apply + sumP3.apply + (sumP4?.apply || 0)
      },
      hasEssay: isPeriodic1011
    }
  };
};
