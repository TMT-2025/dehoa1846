import React, { useState, useEffect } from 'react';
import { CURRICULUM, sortChaptersByCurriculum, sortLessonsByNumber } from '../../constants/curriculum';
import { Grade, Chapter, MatrixData, Lesson, ExamType, SavedConfig, isPeriodicExamGrade10or11 } from '../../types/matrix';
import { generateMatrix, distribute } from '../../services/matrixService';
import { MatrixDisplay } from './MatrixDisplay';
import { 
  Layout, Plus, CheckCircle, Trash2, Save, 
  ChevronDown, ChevronUp, AlertTriangle, Settings2, RefreshCw, 
  Check, FileText, ChevronRight, Sparkles, Layers, ListFilter,
  Edit3, X, CheckCircle2, RotateCcw
} from 'lucide-react';
import { saveMatrixConfig } from '../../services/storageService';

interface MatrixCreatorProps {
  onTransferToExam: (matrixData: MatrixData) => void;
  initialMatrixData?: MatrixData | null;
  loadedConfig?: SavedConfig | null;
  onClearLoadedConfig?: () => void;
}

// Helper: Safely restore lessons and reconstruct missing part2Hosts from generatedMatrix if needed
const restoreLessonsWithPart2Hosts = (lessons: Lesson[], matrix?: MatrixData | null, targetHosts: number = 4): Lesson[] => {
  if (!lessons || lessons.length === 0) return [];

  let normalizedLessons: Lesson[] = lessons.map(l => ({
    ...l,
    subItems: l.subItems ? [...l.subItems] : [],
    part2Hosts: l.part2Hosts ? [...l.part2Hosts] : []
  }));

  const currentTotalHosts = normalizedLessons.reduce((acc, l) => acc + (l.part2Hosts?.length || 0), 0);
  if (currentTotalHosts >= targetHosts) {
    return sortLessonsByNumber(normalizedLessons);
  }

  // Restore 4 hosts from generatedMatrix if part2Hosts was cleared or lost
  if (matrix && matrix.rows && matrix.rows.length > 0) {
    const p2Rows = matrix.rows.filter(r => r.part2 && (r.part2.know > 0 || r.part2.understand > 0 || r.part2.apply > 0));
    if (p2Rows.length > 0) {
      normalizedLessons = normalizedLessons.map(lesson => {
        const matchingDetailNames = p2Rows
          .filter(r => r.lessonName === lesson.name)
          .map(r => r.detailName);

        if (matchingDetailNames.length === 0) return lesson;

        const currentHosts = new Set(lesson.part2Hosts || []);
        matchingDetailNames.forEach(detail => currentHosts.add(detail));

        const currentSubItems = new Set(lesson.subItems || []);
        matchingDetailNames.forEach(detail => currentSubItems.add(detail));

        return {
          ...lesson,
          subItems: Array.from(currentSubItems),
          part2Hosts: Array.from(currentHosts)
        };
      });
    }
  }

  return sortLessonsByNumber(normalizedLessons);
};

// Helper: Synchronize lessons when user toggles or changes chapters
const syncLessonsWithChapters = (
  currentLessons: Lesson[], 
  chapters: Chapter[], 
  isCustom: boolean,
  grade: Grade | null
): Lesson[] => {
  if (isCustom) return sortLessonsByNumber(currentLessons);
  if (chapters.length === 0) {
    return sortLessonsByNumber(currentLessons.filter(l => l.id.startsWith('custom_')));
  }

  const sortedChapters = sortChaptersByCurriculum(chapters, grade);
  const result: Lesson[] = [];

  sortedChapters.forEach(chapter => {
    (chapter.lessons || []).forEach(cl => {
      const existing = currentLessons.find(l => l.id === cl.id);
      if (existing) {
        result.push(existing);
      } else {
        result.push({
          ...cl,
          subItems: cl.subItems && cl.subItems.length > 0 
            ? cl.subItems 
            : ['Khái niệm cơ bản & tính chất', 'Ứng dụng & điều chế'],
          part2Hosts: []
        });
      }
    });
  });

  const customLessons = currentLessons.filter(l => l.id.startsWith('custom_'));
  result.push(...customLessons);

  return sortLessonsByNumber(result);
};

// Helper: Lấy danh sách đề mục chuẩn theo SGK từ CURRICULUM
const getDefaultSubItemsForLesson = (lessonId: string): string[] | null => {
  for (const grade of [10, 11, 12]) {
    const chapters = CURRICULUM[grade] || [];
    for (const chap of chapters) {
      const found = (chap.lessons || []).find(l => l.id === lessonId);
      if (found && found.subItems && found.subItems.length > 0) {
        return found.subItems;
      }
    }
  }
  return null;
};

export const MatrixCreator: React.FC<MatrixCreatorProps> = ({ 
  onTransferToExam,
  initialMatrixData,
  loadedConfig,
  onClearLoadedConfig
}) => {
  // Direct state initialization from loadedConfig (Zero Race Condition)
  const [activeGrade, setActiveGrade] = useState<Grade | null>(() => {
    if (loadedConfig?.grade !== undefined) return loadedConfig.grade;
    return 12;
  });

  const [isCustomMode, setIsCustomMode] = useState<boolean>(() => {
    return loadedConfig?.isCustomMode || false;
  });

  const [customChapterName, setCustomChapterName] = useState<string>(() => {
    return loadedConfig?.customChapterName || 'Chủ đề tự do';
  });

  const [examType, setExamType] = useState<ExamType>(() => {
    return loadedConfig?.examType || ExamType.REGULAR;
  });

  const [selectedChapters, setSelectedChapters] = useState<Chapter[]>(() => {
    if (loadedConfig?.selectedChapters && loadedConfig.selectedChapters.length > 0) {
      return sortChaptersByCurriculum(loadedConfig.selectedChapters, loadedConfig.grade);
    }
    const grade = loadedConfig?.grade ?? 12;
    if (grade !== 'Tự do' && CURRICULUM[grade as number]?.length > 0) {
      return [CURRICULUM[grade as number][0]];
    }
    return [];
  });

  const [editableLessons, setEditableLessons] = useState<Lesson[]>(() => {
    if (loadedConfig?.editableLessons && loadedConfig.editableLessons.length > 0) {
      return sortLessonsByNumber(restoreLessonsWithPart2Hosts(loadedConfig.editableLessons, loadedConfig.generatedMatrix));
    }
    const grade = loadedConfig?.grade ?? 12;
    if (grade !== 'Tự do' && CURRICULUM[grade as number]?.length > 0) {
      const defaultChapter = CURRICULUM[grade as number][0];
      return sortLessonsByNumber(defaultChapter.lessons.map(cl => ({
        ...cl,
        subItems: cl.subItems && cl.subItems.length > 0 ? [...cl.subItems] : ['Khái niệm cơ bản & tính chất', 'Ứng dụng & điều chế'],
        part2Hosts: []
      })));
    }
    return [];
  });

  const [newLessonName, setNewLessonName] = useState('');
  const [extraRequirements, setExtraRequirements] = useState<string>(() => {
    return loadedConfig?.extraRequirements || '';
  });

  const [matrixData, setMatrixData] = useState<MatrixData | null>(() => {
    return loadedConfig?.generatedMatrix || initialMatrixData || null;
  });

  const [editingConfigId, setEditingConfigId] = useState<string | null>(() => {
    return loadedConfig?.id || null;
  });

  const [editingConfigName, setEditingConfigName] = useState<string | null>(() => {
    return loadedConfig?.name || null;
  });

  const [currentStep, setCurrentStep] = useState<1 | 2>(() => {
    return loadedConfig ? 2 : 1;
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [showEditor, setShowEditor] = useState<boolean>(true);
  const [expandAllLessons, setExpandAllLessons] = useState<boolean>(() => Boolean(loadedConfig));
  const [expandedLessonId, setExpandedLessonId] = useState<string | null>(() => {
    if (loadedConfig?.editableLessons) {
      const host = loadedConfig.editableLessons.find(l => (l.part2Hosts?.length || 0) > 0);
      return host ? host.id : null;
    }
    return null;
  });

  // Lưu lịch sử các mục kiến thức đã bị xóa theo từng bài học để phục hồi
  const [deletedSubItemsHistory, setDeletedSubItemsHistory] = useState<Record<string, { item: string; index: number; wasHost?: boolean }[]>>({});

  // Cấu hình linh hoạt theo định dạng đề: Định kì lớp 10, 11 (2 bối cảnh P.II, 27 lệnh có tự luận) vs Lớp 12 (4 bối cảnh P.II, 40 lệnh trắc nghiệm)
  const isPeriodic1011 = isPeriodicExamGrade10or11(activeGrade, examType);
  const targetP2Hosts = isPeriodic1011 ? 2 : 4;
  const targetTotalCommands = isPeriodic1011 ? 27 : 40;

  // Tự động thu gọn số bối cảnh nếu vượt quá targetP2Hosts khi chuyển đổi lớp/kì thi
  useEffect(() => {
    const currentHostsCount = editableLessons.reduce((acc, l) => acc + (l.part2Hosts?.length || 0), 0);
    if (currentHostsCount > targetP2Hosts) {
      let excess = currentHostsCount - targetP2Hosts;
      setEditableLessons(prev => prev.map(l => {
        if (!l.part2Hosts || l.part2Hosts.length === 0 || excess <= 0) return l;
        const keepCount = Math.max(0, l.part2Hosts.length - excess);
        excess -= (l.part2Hosts.length - keepCount);
        return {
          ...l,
          part2Hosts: l.part2Hosts.slice(0, keepCount)
        };
      }));
    }
  }, [targetP2Hosts]);

  const handleGradeSelect = (grade: Grade) => {
    setIsCustomMode(false);
    setActiveGrade(grade);
    const defaultChaps = CURRICULUM[grade as number] || [];
    const newSelected = defaultChaps.length > 0 ? [defaultChaps[0]] : [];
    setSelectedChapters(newSelected);
    
    // Auto load lessons of the first chapter for the newly selected grade
    const newLessons = newSelected.flatMap(ch => ch.lessons.map(l => ({
      ...l,
      subItems: l.subItems && l.subItems.length > 0 ? [...l.subItems] : ['Khái niệm cơ bản & tính chất', 'Ứng dụng & điều chế'],
      part2Hosts: []
    })));
    setEditableLessons(sortLessonsByNumber(newLessons));

    setExamType(ExamType.REGULAR);
    setMatrixData(null);
    setShowEditor(true);
    setCurrentStep(1);
    setEditingConfigId(null);
    setEditingConfigName(null);
    if (onClearLoadedConfig) onClearLoadedConfig();
  };

  const handleCustomModeSelect = () => {
    setIsCustomMode(true);
    setActiveGrade('Tự do');
    setExamType(ExamType.CUSTOM);
    setCustomChapterName('Chủ đề tự do');
    setSelectedChapters([{
      id: 'custom_main',
      name: 'Chủ đề tự do',
      lessons: []
    }]);
    setEditableLessons([]);
    setMatrixData(null);
    setShowEditor(true);
    setCurrentStep(2);
    setEditingConfigId(null);
    setEditingConfigName(null);
    if (onClearLoadedConfig) onClearLoadedConfig();
  };

  const toggleChapter = (chapter: Chapter) => {
    const isMultiple = [
      ExamType.MID_TERM_1, ExamType.END_TERM_1, 
      ExamType.MID_TERM_2, ExamType.END_TERM_2, 
      ExamType.CUSTOM
    ].includes(examType);

    setSelectedChapters(prev => {
      let nextChapters: Chapter[];
      const exists = prev.find(c => c.id === chapter.id);
      if (exists) {
        nextChapters = prev.filter(c => c.id !== chapter.id);
      } else {
        nextChapters = isMultiple ? [...prev, chapter] : [chapter];
      }
      // Strictly sort chapters in curriculum order
      if (!isCustomMode && activeGrade && activeGrade !== 'Tự do') {
        nextChapters = sortChaptersByCurriculum(nextChapters, activeGrade);
      }
      // Synchronize editableLessons directly and safely in sorted order
      setEditableLessons(prevLessons => syncLessonsWithChapters(prevLessons, nextChapters, isCustomMode, activeGrade));
      return nextChapters;
    });
  };

  const handleSelectAllChapters = () => {
    if (activeGrade && activeGrade !== 'Tự do') {
      const allChapters = CURRICULUM[activeGrade as number] || [];
      setSelectedChapters(allChapters);
      setEditableLessons(prevLessons => syncLessonsWithChapters(prevLessons, allChapters, isCustomMode, activeGrade));
    }
  };

  const handleDeselectAllChapters = () => {
    setSelectedChapters([]);
    setEditableLessons(prevLessons => syncLessonsWithChapters(prevLessons, [], isCustomMode, activeGrade));
  };

  const handleAddLesson = () => {
    if (!newLessonName.trim()) return;
    const newLesson: Lesson = {
      id: `custom_${Date.now()}`,
      name: newLessonName.trim(),
      subItems: ['Khái niệm cơ bản', 'Bài tập vận dụng'],
      part2Hosts: []
    };
    setEditableLessons(sortLessonsByNumber([...editableLessons, newLesson]));
    setNewLessonName('');
    setExpandedLessonId(newLesson.id);
  };

  const handleRemoveLesson = (id: string) => {
    setEditableLessons(editableLessons.filter(l => l.id !== id));
  };

  const handleAddSubItem = (lessonId: string, itemName: string) => {
    if (!itemName.trim()) return;
    const items = itemName.split(/[,;]/).map(i => i.trim()).filter(i => i.length > 0);
    
    setEditableLessons(prev => prev.map(l => {
      if (l.id === lessonId) {
        const currentItems = l.subItems || [];
        const newItems = [...currentItems];
        for (const item of items) {
          if (!newItems.includes(item)) {
            newItems.push(item);
          }
        }
        return { ...l, subItems: newItems };
      }
      return l;
    }));
  };

  const handleRemoveSubItem = (lessonId: string, index: number) => {
    setEditableLessons(prev => prev.map(l => {
      if (l.id === lessonId) {
        const currentItems = l.subItems || [];
        const itemName = currentItems[index];
        if (!itemName) return l;

        const wasHost = (l.part2Hosts || []).includes(itemName);
        const newHosts = (l.part2Hosts || []).filter(h => h !== itemName);

        // Lưu vào lịch sử đã xóa để có thể phục hồi
        setDeletedSubItemsHistory(history => {
          const prevList = history[lessonId] || [];
          return {
            ...history,
            [lessonId]: [...prevList, { item: itemName, index, wasHost }]
          };
        });

        return { 
          ...l, 
          subItems: currentItems.filter((_, i) => i !== index),
          part2Hosts: newHosts
        };
      }
      return l;
    }));
  };

  // Phục hồi mục bị xóa gần nhất của bài học này
  const handleRestoreLastDeletedSubItem = (lessonId: string) => {
    const history = deletedSubItemsHistory[lessonId];
    if (!history || history.length === 0) {
      // Nếu không có trong lịch sử xóa phiên này, kiểm tra khôi phục từ SGK
      const defaultItems = getDefaultSubItemsForLesson(lessonId);
      if (defaultItems) {
        handleRestoreDefaultSubItems(lessonId);
      }
      return;
    }

    const lastDeleted = history[history.length - 1];
    const newHistory = history.slice(0, -1);

    setDeletedSubItemsHistory(prev => ({
      ...prev,
      [lessonId]: newHistory
    }));

    setEditableLessons(prev => prev.map(l => {
      if (l.id === lessonId) {
        const currentItems = [...(l.subItems || [])];
        const insertAt = Math.min(Math.max(lastDeleted.index, 0), currentItems.length);
        currentItems.splice(insertAt, 0, lastDeleted.item);

        return {
          ...l,
          subItems: currentItems
        };
      }
      return l;
    }));
  };

  // Phục hồi một mục cụ thể theo chỉ số trong lịch sử xóa
  const handleRestoreSpecificDeletedItem = (lessonId: string, historyIndex: number) => {
    const history = deletedSubItemsHistory[lessonId];
    if (!history || !history[historyIndex]) return;

    const target = history[historyIndex];
    const newHistory = history.filter((_, i) => i !== historyIndex);

    setDeletedSubItemsHistory(prev => ({
      ...prev,
      [lessonId]: newHistory
    }));

    setEditableLessons(prev => prev.map(l => {
      if (l.id === lessonId) {
        const currentItems = [...(l.subItems || [])];
        const insertAt = Math.min(Math.max(target.index, 0), currentItems.length);
        currentItems.splice(insertAt, 0, target.item);

        return {
          ...l,
          subItems: currentItems
        };
      }
      return l;
    }));
  };

  // Khôi phục toàn bộ danh sách đề mục gốc của bài học theo SGK
  const handleRestoreDefaultSubItems = (lessonId: string) => {
    const defaultItems = getDefaultSubItemsForLesson(lessonId);
    if (!defaultItems) return;

    setEditableLessons(prev => prev.map(l => {
      if (l.id === lessonId) {
        return {
          ...l,
          subItems: [...defaultItems]
        };
      }
      return l;
    }));

    setDeletedSubItemsHistory(prev => {
      const copy = { ...prev };
      delete copy[lessonId];
      return copy;
    });
  };

  // Bỏ chọn toàn bộ các mục trong một bài học (đánh dấu bài học không kiểm tra)
  const handleClearLessonSubItems = (lessonId: string) => {
    setEditableLessons(prev => prev.map(l => {
      if (l.id === lessonId) {
        const currentItems = l.subItems || [];
        if (currentItems.length > 0) {
          setDeletedSubItemsHistory(history => {
            const prevList = history[lessonId] || [];
            const newEntries = currentItems.map((item, idx) => ({
              item,
              index: idx,
              wasHost: (l.part2Hosts || []).includes(item)
            }));
            return {
              ...history,
              [lessonId]: [...prevList, ...newEntries]
            };
          });
        }
        return {
          ...l,
          subItems: [],
          part2Hosts: []
        };
      }
      return l;
    }));
  };

  // Toggle Part II context on/off
  const togglePart2Host = (lessonId: string, itemName: string) => {
    const totalSelected = editableLessons.reduce((acc, l) => acc + (l.part2Hosts?.length || 0), 0);
    
    setEditableLessons(prev => prev.map(l => {
      if (l.id === lessonId) {
        const currentHosts = l.part2Hosts || [];
        if (currentHosts.includes(itemName)) {
          // Bỏ chọn bối cảnh này
          return { ...l, part2Hosts: currentHosts.filter(h => h !== itemName) };
        } else {
          // Thêm bối cảnh này
          if (totalSelected >= targetP2Hosts) {
            alert(`Bạn đã chọn đủ ${targetP2Hosts} bối cảnh cho Phần II (Đúng/Sai). Vui lòng bỏ chọn bớt một bối cảnh (nhấn dấu ✕ ở bảng trên) nếu muốn chọn mục này!`);
            return l; 
          }
          return { ...l, part2Hosts: [...currentHosts, itemName] };
        }
      }
      return l;
    }));
  };

  const totalPart2Selected = editableLessons.reduce((acc, l) => acc + (l.part2Hosts?.length || 0), 0);

  // Extract all selected Part II items for the summary panel
  const selectedPart2Items = sortLessonsByNumber(editableLessons).flatMap(l => 
    (l.part2Hosts || []).map(item => ({
      lessonId: l.id,
      lessonName: l.name,
      item
    }))
  );

  // Tự động phân bổ đều bối cảnh P.II cho các chương (2 bối cảnh cho lớp 10,11 định kì; 4 bối cảnh cho lớp 12)
  const autoDistributeHostsAcrossChapters = (
    currentLessons: Lesson[], 
    chapters: Chapter[], 
    grade: Grade | null,
    targetHosts: number = targetP2Hosts
  ): Lesson[] => {
    const sortedChaps = sortChaptersByCurriculum(chapters, grade);
    const numChaps = sortedChaps.length;
    if (numChaps === 0) return currentLessons;

    const p2TargetPerChap = distribute(targetHosts, numChaps);
    let lessonsCopy: Lesson[] = currentLessons.map(l => ({
      ...l,
      part2Hosts: [] as string[]
    }));

    let totalAllocated = 0;

    // Phân bổ bối cảnh vào từng chương
    sortedChaps.forEach((chap, cIdx) => {
      const targetForChap = p2TargetPerChap[cIdx];
      let chapAllocated = 0;
      const chapLessons = lessonsCopy.filter(l => 
        (chap.lessons || []).some(cl => cl.id === l.id) || l.id.startsWith('custom_')
      );

      // Ưu tiên chọn từ các bài học khác nhau trong chương
      for (const lesson of chapLessons) {
        if (chapAllocated >= targetForChap || totalAllocated >= targetHosts) break;
        if (!lesson.subItems || lesson.subItems.length === 0) continue;

        for (const sub of lesson.subItems) {
          if (!lesson.part2Hosts.includes(sub)) {
            lesson.part2Hosts.push(sub);
            chapAllocated++;
            totalAllocated++;
            break; // Mỗi bài trong chương lấy 1 mục trước
          }
        }
      }

      // Nếu vẫn chưa đủ chỉ tiêu của chương và còn bài/mục
      if (chapAllocated < targetForChap && totalAllocated < targetHosts) {
        for (const lesson of chapLessons) {
          if (chapAllocated >= targetForChap || totalAllocated >= targetHosts) break;
          if (!lesson.subItems) continue;
          for (const sub of lesson.subItems) {
            if (chapAllocated >= targetForChap || totalAllocated >= targetHosts) break;
            if (!lesson.part2Hosts.includes(sub)) {
              lesson.part2Hosts.push(sub);
              chapAllocated++;
              totalAllocated++;
            }
          }
        }
      }
    });

    // Nếu vẫn chưa đủ (do chương nào đó ít bài), bù từ các bài còn lại
    if (totalAllocated < targetHosts) {
      for (const lesson of lessonsCopy) {
        if (totalAllocated >= targetHosts) break;
        if (!lesson.subItems) continue;
        for (const sub of lesson.subItems) {
          if (totalAllocated >= targetHosts) break;
          if (!lesson.part2Hosts.includes(sub)) {
            lesson.part2Hosts.push(sub);
            totalAllocated++;
          }
        }
      }
    }

    return lessonsCopy;
  };

  // Auto select hosts if user hasn't selected yet or requests auto balance
  const handleAutoSelectHosts = () => {
    const newLessons = autoDistributeHostsAcrossChapters(editableLessons, selectedChapters, activeGrade, targetP2Hosts);
    setEditableLessons(newLessons);
    return newLessons;
  };

  const handleGenerate = () => {
    const activeLessons = editableLessons.filter(l => l.subItems && l.subItems.length > 0);
    if (!activeGrade || selectedChapters.length === 0 || activeLessons.length === 0) {
      alert("Vui lòng chọn ít nhất một chương và có ít nhất một mục nội dung được chọn để kiểm tra!");
      return;
    }
    
    let lessonsToUse = editableLessons;
    if (totalPart2Selected < targetP2Hosts) {
      const confirmAuto = confirm(`Bạn mới chọn ${totalPart2Selected}/${targetP2Hosts} bối cảnh cho Phần II. Bạn có muốn hệ thống tự động phân bổ đều ${targetP2Hosts} bối cảnh cho các chương không?`);
      if (confirmAuto) {
        lessonsToUse = handleAutoSelectHosts();
      } else {
        return;
      }
    }

    setIsGenerating(true);

    const sortedChapters = sortChaptersByCurriculum(selectedChapters, activeGrade);
    const customChapters = isCustomMode 
      ? [{
          id: 'custom_main',
          name: customChapterName,
          lessons: sortLessonsByNumber(lessonsToUse.filter(l => l.subItems && l.subItems.length > 0))
        }]
      : sortedChapters.map(chapter => ({
          ...chapter,
          lessons: sortLessonsByNumber(lessonsToUse.filter(el => 
            (chapter.lessons.some(cl => cl.id === el.id) || el.id.startsWith('custom_')) &&
            el.subItems && el.subItems.length > 0
          ))
        }));

    setTimeout(() => {
      const data = generateMatrix(activeGrade, customChapters, examType, extraRequirements);
      setMatrixData(data);
      setIsGenerating(false);
      setShowEditor(false);

      // Auto sync update into saved storage if currently editing
      if (editingConfigId) {
        const updatedConfig: SavedConfig = {
          id: editingConfigId,
          name: editingConfigName || `Ma trận ${activeGrade} - ${examType}`,
          timestamp: Date.now(),
          grade: activeGrade,
          selectedChapters,
          examType,
          editableLessons: lessonsToUse,
          extraRequirements,
          isCustomMode,
          customChapterName,
          generatedMatrix: data
        };
        saveMatrixConfig(updatedConfig);
      }

      setTimeout(() => {
        const anchor = document.getElementById('matrix-result-anchor');
        if (anchor) {
          anchor.scrollIntoView({ behavior: 'smooth' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }, 50);
    }, 400);
  };

  const handleApplyExtraRequirements = (newReq: string) => {
    setExtraRequirements(newReq);
    const lessonsToUse = editableLessons;
    const sortedChapters = sortChaptersByCurriculum(selectedChapters, activeGrade);
    const customChapters = isCustomMode 
      ? [{
          id: 'custom_main',
          name: customChapterName,
          lessons: sortLessonsByNumber(lessonsToUse.filter(l => l.subItems && l.subItems.length > 0))
        }]
      : sortedChapters.map(chapter => ({
          ...chapter,
          lessons: sortLessonsByNumber(lessonsToUse.filter(el => 
            (chapter.lessons.some(cl => cl.id === el.id) || el.id.startsWith('custom_')) &&
            el.subItems && el.subItems.length > 0
          ))
        }));

    const data = generateMatrix(activeGrade, customChapters, examType, newReq);
    setMatrixData(data);

    if (editingConfigId) {
      const updatedConfig: SavedConfig = {
        id: editingConfigId,
        name: editingConfigName || `Ma trận ${activeGrade} - ${examType}`,
        timestamp: Date.now(),
        grade: activeGrade,
        selectedChapters,
        examType,
        editableLessons: lessonsToUse,
        extraRequirements: newReq,
        isCustomMode,
        customChapterName,
        generatedMatrix: data
      };
      saveMatrixConfig(updatedConfig);
    }
  };

  const handleSaveConfig = () => {
    if (!activeGrade) return;

    if (editingConfigId) {
      const confirmUpdate = confirm(`Bạn đang chỉnh sửa ma trận "${editingConfigName}".\n\n• Nhấn [OK] để CẬP NHẬT ĐÈ lên mẫu ma trận này trong Kho lưu trữ.\n• Nhấn [Cancel] để LƯU THÀNH BẢN SAO MỚI.`);
      if (confirmUpdate) {
        const updatedConfig: SavedConfig = {
          id: editingConfigId,
          name: editingConfigName || `Ma trận ${activeGrade} - ${examType}`,
          timestamp: Date.now(),
          grade: activeGrade,
          selectedChapters,
          examType,
          editableLessons,
          extraRequirements,
          isCustomMode,
          customChapterName,
          generatedMatrix: matrixData || undefined
        };
        saveMatrixConfig(updatedConfig);
        alert(`Đã cập nhật thành công ma trận: "${updatedConfig.name}" vào Kho lưu trữ!`);
        return;
      }
    }

    const defaultName = editingConfigName 
      ? `${editingConfigName} (Bản sao)` 
      : `Ma trận ${activeGrade} - ${examType} - ${new Date().toLocaleDateString('vi-VN')}`;
    const name = prompt('Nhập tên để lưu mẫu ma trận:', defaultName);
    if (!name) return;

    const newConfig: SavedConfig = {
      id: `config_${Date.now()}`,
      name,
      timestamp: Date.now(),
      grade: activeGrade,
      selectedChapters,
      examType,
      editableLessons,
      extraRequirements,
      isCustomMode,
      customChapterName,
      generatedMatrix: matrixData || undefined
    };

    saveMatrixConfig(newConfig);
    setEditingConfigId(newConfig.id);
    setEditingConfigName(newConfig.name);
    alert('Đã lưu mẫu ma trận thành công vào kho lưu trữ!');
  };

  const handleCancelEditing = () => {
    setEditingConfigId(null);
    setEditingConfigName(null);
    if (onClearLoadedConfig) {
      onClearLoadedConfig();
    }
  };

  return (
    <div className="space-y-6">
      
      {/* Editing Mode Banner (When loaded from Storage) */}
      {editingConfigId && (
        <div className="bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 text-slate-950 p-4 rounded-2xl shadow-lg border border-amber-300 flex flex-col md:flex-row items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-slate-950 text-amber-400 rounded-xl shadow-md">
              <Edit3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-950 text-amber-300">
                  Đang Chỉnh Sửa Ma Trận Đã Lưu
                </span>
                <span className="text-xs font-bold text-slate-900">
                  {activeGrade === 'Tự do' ? 'Tự do' : `Khối lớp ${activeGrade}`} • {examType}
                </span>
              </div>
              <p className="text-base font-black text-slate-950 mt-0.5">
                {editingConfigName}
              </p>
              <p className="text-xs text-slate-800 font-medium">
                Bạn có thể thay đổi các câu Phần II, điều chỉnh bài học bên dưới, sau đó bấm <b>"Cập nhật ma trận"</b> để tái tạo bảng.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCancelEditing}
              className="px-3.5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-white font-bold text-xs transition-colors shadow-sm"
            >
              Hủy chỉnh sửa (Tạo mới)
            </button>
          </div>
        </div>
      )}

      {/* Editor Panel */}
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden no-print">
        
        {/* Step Indicator Header */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-600 rounded-xl shadow">
              <Layers className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                {editingConfigId ? `Chỉnh Sửa Ma Trận: ${editingConfigName}` : 'Thiết Lập Ma Trận Đề Kiểm Tra (GDPT 2018)'}
              </h2>
              <p className="text-xs text-indigo-300">
                {isPeriodic1011 
                  ? 'Định dạng kiểm tra định kì Lớp 10/11: 4 phần (21 câu - 27 lệnh hỏi - 10 điểm: TN 7.0đ + TL 3.0đ) • Tỉ lệ điểm: 40% Biết - 30% Hiểu - 30% Vận dụng' 
                  : 'Phân bổ chuẩn 40 lệnh hỏi (16 Biết, 12 Hiểu, 12 Vận dụng) • Tỉ lệ điểm: 40% Biết - 30% Hiểu - 30% Vận dụng'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {matrixData && (
              <button
                onClick={() => setShowEditor(!showEditor)}
                className="px-4 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition-all flex items-center gap-1.5"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{showEditor ? 'Thu gọn bảng chọn' : 'Mở bảng chỉnh sửa'}</span>
              </button>
            )}

            <div className="flex items-center bg-slate-800/80 p-1 rounded-xl text-xs font-bold">
              <button
                onClick={() => setCurrentStep(1)}
                className={`px-3 py-1 rounded-lg transition-colors ${currentStep === 1 ? 'bg-indigo-600 text-white shadow' : 'text-slate-400'}`}
              >
                Bước 1: Phạm vi
              </button>
              <button
                onClick={() => setCurrentStep(2)}
                className={`px-3 py-1 rounded-lg transition-colors ${currentStep === 2 ? 'bg-indigo-600 text-white shadow' : 'text-slate-400'}`}
              >
                Bước 2: Phân bổ câu Phần II
              </button>
            </div>
          </div>
        </div>

        {/* Content Body */}
        {showEditor && (
          <div className="p-6 space-y-6">
            
            {/* STEP 1: Grade, ExamType, Chapters */}
            {currentStep === 1 && (
              <div className="space-y-6">
                
                {/* Grade Selection */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                    1. Chọn Khối Lớp Học
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[10, 11, 12].map((g) => (
                      <button
                        key={g}
                        onClick={() => handleGradeSelect(g as Grade)}
                        className={`p-4 rounded-xl border text-center transition-all font-bold ${
                          activeGrade === g && !isCustomMode
                            ? 'border-indigo-600 bg-indigo-50/80 text-indigo-900 shadow-md ring-2 ring-indigo-500/20'
                            : 'border-slate-200 hover:border-indigo-300 text-slate-700 bg-white'
                        }`}
                      >
                        <div className="text-xl font-extrabold text-indigo-600">Lớp {g}</div>
                        <div className="text-[11px] font-medium text-slate-500 mt-1">
                          {CURRICULUM[g].length} chương sách
                        </div>
                      </button>
                    ))}

                    <button
                      onClick={handleCustomModeSelect}
                      className={`p-4 rounded-xl border text-center transition-all font-bold ${
                        isCustomMode
                          ? 'border-indigo-600 bg-indigo-50/80 text-indigo-900 shadow-md ring-2 ring-indigo-500/20'
                          : 'border-slate-200 hover:border-indigo-300 text-slate-700 bg-white'
                      }`}
                    >
                      <div className="text-xl font-extrabold text-amber-600">Tự do</div>
                      <div className="text-[11px] font-medium text-slate-500 mt-1">Tự nhập nội dung</div>
                    </button>
                  </div>
                </div>

                {/* Exam Type Selection */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                    2. Hình thức kiểm tra
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {Object.values(ExamType).map((type) => (
                      <button
                        key={type}
                        onClick={() => {
                          setExamType(type);
                          setMatrixData(null);
                          const isMultiple = [
                            ExamType.MID_TERM_1, ExamType.END_TERM_1, 
                            ExamType.MID_TERM_2, ExamType.END_TERM_2, 
                            ExamType.CUSTOM
                          ].includes(type);
                          if (!isMultiple && selectedChapters.length > 1) {
                            const sorted = sortChaptersByCurriculum(selectedChapters, activeGrade);
                            const single = [sorted[0]];
                            setSelectedChapters(single);
                            setEditableLessons(prev => syncLessonsWithChapters(prev, single, isCustomMode, activeGrade));
                          }
                        }}
                        className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition-all text-center ${
                          examType === type
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Chapter Selection (if not custom mode) */}
                {!isCustomMode && activeGrade && activeGrade !== 'Tự do' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        3. Chọn Chương Học Áp Dụng (Đã chọn: {selectedChapters.length})
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={handleSelectAllChapters}
                          className="text-xs font-bold text-indigo-600 hover:underline"
                        >
                          Chọn tất cả
                        </button>
                        <span className="text-slate-300">•</span>
                        <button
                          onClick={handleDeselectAllChapters}
                          className="text-xs font-bold text-slate-500 hover:underline"
                        >
                          Bỏ chọn
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {CURRICULUM[activeGrade as number]?.map((chapter) => {
                        const isSelected = selectedChapters.some(c => c.id === chapter.id);
                        return (
                          <div
                            key={chapter.id}
                            onClick={() => toggleChapter(chapter)}
                            className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                              isSelected
                                ? 'bg-indigo-50/70 border-indigo-500 shadow-sm'
                                : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {}}
                              className="mt-0.5 w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                            />
                            <div className="flex-1 min-w-0">
                              <p className={`text-xs font-bold leading-tight ${isSelected ? 'text-indigo-950' : 'text-slate-800'}`}>
                                {chapter.name}
                              </p>
                              <p className="text-[11px] text-slate-500 mt-1">
                                {chapter.lessons.length} bài học: {chapter.lessons.map(l => l.name).join(', ')}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Custom mode chapter name */}
                {isCustomMode && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                      Tên chủ đề / phạm vi kiến thức
                    </label>
                    <input
                      type="text"
                      value={customChapterName}
                      onChange={(e) => setCustomChapterName(e.target.value)}
                      placeholder="VD: Ôn tập Este - Cacbohidrat"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-500 outline-none text-sm"
                    />
                  </div>
                )}

                {/* Move to Step 2 Button */}
                <div className="pt-4 flex justify-end">
                  <button
                    onClick={() => {
                      if (selectedChapters.length === 0 && !isCustomMode) {
                        alert("Vui lòng chọn ít nhất một chương học!");
                        return;
                      }
                      setCurrentStep(2);
                    }}
                    className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
                  >
                    <span>Tiếp tục: Phân bổ câu hỏi & Chọn bối cảnh Phần II</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

              </div>
            )}

            {/* STEP 2: Lesson items & Part II Host selection */}
            {currentStep === 2 && (
              <div className="space-y-6">
                
                {/* 1. DEDICATED PANEL: Các bối cảnh đã chọn cho Phần II (Đúng/Sai) */}
                <div className="p-4 bg-emerald-50/90 border border-emerald-300 rounded-2xl space-y-3 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-pulse"></span>
                      <h4 className="text-xs font-black uppercase tracking-wider text-emerald-950">
                        {targetP2Hosts} Bối cảnh đã ấn định cho Phần II (Đúng/Sai):
                      </h4>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-black ${
                        totalPart2Selected === targetP2Hosts 
                          ? 'bg-emerald-600 text-white' 
                          : 'bg-amber-500 text-white animate-bounce'
                      }`}>
                        {totalPart2Selected}/{targetP2Hosts} bối cảnh
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleAutoSelectHosts}
                        className="text-xs font-bold text-emerald-800 hover:text-emerald-950 bg-emerald-100 hover:bg-emerald-200 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
                        title={`Tự động phân bổ đều ${targetP2Hosts} câu Phần II cho các chương đã chọn`}
                      >
                        ⚡ Phân bổ đều P.II các chương
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-emerald-800">
                    {isPeriodic1011 
                      ? 'Đề định kì Lớp 10/11 có 2 câu Đúng/Sai (tổng 8 ý = 2.0 điểm: 4 Biết, 4 Hiểu). Mỗi bối cảnh Phần II tương ứng với 1 câu Đúng/Sai (2 Biết, 2 Hiểu). Bạn có thể bấm dấu ✕ để bỏ chọn và chọn bối cảnh khác từ danh sách bài học bên dưới.'
                      : 'Mỗi bối cảnh Phần II tương ứng với 1 câu Đúng/Sai (gồm 4 ý: 1 Biết, 2 Hiểu, 1 Vận dụng). Bạn có thể bấm dấu ✕ để bỏ chọn một bối cảnh và chọn bối cảnh khác từ danh sách bài học bên dưới.'}
                  </p>

                  {/* Visual Selected Context Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {selectedPart2Items.map(({ lessonId, lessonName, item }, idx) => (
                      <div 
                        key={`${lessonId}-${item}-${idx}`} 
                        className="flex items-center justify-between p-3 bg-white border border-emerald-300 rounded-xl shadow-xs text-xs group hover:border-emerald-500 transition-colors"
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-black uppercase px-1.5 py-0.2 bg-emerald-100 text-emerald-800 rounded">
                              Câu {idx + 1}
                            </span>
                            <p className="text-[11px] text-slate-500 font-bold truncate">{lessonName}</p>
                          </div>
                          <p className="font-extrabold text-emerald-950 truncate mt-0.5">• {item}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => togglePart2Host(lessonId, item)}
                          className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded-lg transition-colors"
                          title="Bỏ chọn bối cảnh này"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}

                    {/* Empty Slots */}
                    {Array.from({ length: Math.max(0, 4 - totalPart2Selected) }).map((_, i) => (
                      <div 
                        key={`empty-${i}`} 
                        className="flex items-center justify-center p-3 border-2 border-dashed border-amber-300 bg-amber-50/50 rounded-xl text-xs text-amber-800 font-bold text-center"
                      >
                        <span>+ Còn trống vị trí {totalPart2Selected + i + 1} (Chọn từ bài học bên dưới)</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. Lessons & Sub-items Selection List */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Danh sách bài học & Chi tiết nội dung ({editableLessons.length} bài)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setExpandAllLessons(!expandAllLessons)}
                      className="text-xs font-bold text-indigo-600 hover:underline"
                    >
                      {expandAllLessons ? 'Thu gọn tất cả bài học' : 'Mở rộng tất cả bài học'}
                    </button>
                  </div>

                  <div className="space-y-3 max-h-[550px] overflow-y-auto pr-1">
                    {sortLessonsByNumber(editableLessons).map((lesson) => {
                      const isExpanded = expandAllLessons || expandedLessonId === lesson.id;
                      const hostCount = lesson.part2Hosts?.length || 0;
                      const lessonDeletedHistory = deletedSubItemsHistory[lesson.id] || [];
                      const hasDeletedItems = lessonDeletedHistory.length > 0;
                      const defaultSubItems = getDefaultSubItemsForLesson(lesson.id);
                      const isLessonActive = (lesson.subItems?.length || 0) > 0;

                      return (
                        <div key={lesson.id} className={`border rounded-xl overflow-hidden shadow-xs transition-colors ${
                          isLessonActive ? 'border-slate-200 bg-slate-50/50' : 'border-dashed border-slate-300 bg-slate-100/60 opacity-80'
                        }`}>
                          <div 
                            onClick={() => {
                              if (expandAllLessons) setExpandAllLessons(false);
                              setExpandedLessonId(isExpanded ? null : lesson.id);
                            }}
                            className="p-3.5 bg-white hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors border-b border-slate-100"
                          >
                            <div className="flex items-center gap-2">
                              <span className={`font-bold text-xs ${isLessonActive ? 'text-slate-800' : 'text-slate-500 line-through'}`}>
                                {lesson.name}
                              </span>
                              {isLessonActive ? (
                                <span className="text-[10px] px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full font-semibold">
                                  {lesson.subItems?.length || 0} mục đã chọn
                                </span>
                              ) : (
                                <span className="text-[10px] px-2 py-0.5 bg-rose-100 text-rose-700 rounded-full font-bold">
                                  Không kiểm tra (Đã bỏ bài này)
                                </span>
                              )}
                              {hasDeletedItems && isLessonActive && (
                                <span className="text-[10px] px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full font-bold flex items-center gap-1">
                                  <RotateCcw className="w-2.5 h-2.5 text-amber-600" />
                                  <span>{lessonDeletedHistory.length} mục đã bỏ</span>
                                </span>
                              )}
                              {hostCount > 0 && (
                                <span className="text-[10px] px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full font-bold flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>{hostCount} bối cảnh P.II</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {/* Nút bật/tắt toàn bộ bài học */}
                              {isLessonActive ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleClearLessonSubItems(lesson.id);
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-bold text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg border border-slate-200 hover:border-rose-200 transition-colors"
                                  title="Bỏ chọn toàn bộ bài học này (không đưa vào ma trận kiểm tra)"
                                >
                                  ✕ Bỏ chọn bài
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRestoreDefaultSubItems(lesson.id);
                                  }}
                                  className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-300 transition-colors shadow-2xs"
                                  title="Chọn lại bài học này vào ma trận kiểm tra"
                                >
                                  + Chọn lại bài này
                                </button>
                              )}

                              {lesson.id.startsWith('custom_') && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveLesson(lesson.id);
                                  }}
                                  className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                            </div>
                          </div>

                          {/* Subitems container */}
                          {isExpanded && (
                            <div className="p-4 bg-slate-50 space-y-3">
                              <p className="text-[11px] font-semibold text-slate-600">
                                Tick chọn các mục nội dung kiểm tra. Bấm vào nút <span className="text-emerald-700 font-bold">"+ Đặt làm P.II"</span> để chọn mục làm bối cảnh Đúng/Sai:
                              </p>

                              <div className="space-y-1.5">
                                {lesson.subItems?.map((item, idx) => {
                                  const isHost = lesson.part2Hosts?.includes(item);
                                  return (
                                    <div 
                                      key={idx} 
                                      className={`p-2.5 rounded-lg border flex items-center justify-between text-xs transition-colors ${
                                        isHost 
                                          ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold shadow-xs' 
                                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                                      }`}
                                    >
                                      <label 
                                        className="flex items-center gap-2 cursor-pointer flex-1 min-w-0 pr-2"
                                        onClick={(e) => e.stopPropagation()}
                                        title="Bỏ chọn để không kiểm tra mục này"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={true}
                                          onChange={() => handleRemoveSubItem(lesson.id, idx)}
                                          className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                                        />
                                        <span className="truncate">• {item}</span>
                                      </label>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => togglePart2Host(lesson.id, item)}
                                          className={`px-3 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                                            isHost
                                              ? 'bg-emerald-600 hover:bg-rose-600 text-white shadow-xs'
                                              : 'bg-slate-100 hover:bg-emerald-100 text-slate-700 hover:text-emerald-900'
                                          }`}
                                          title={isHost ? "Bấm để bỏ chọn mục này" : "Bấm để chọn làm bối cảnh Phần II"}
                                        >
                                          {isHost ? '✓ Bối cảnh P.II' : '+ Đặt làm P.II'}
                                        </button>

                                        {/* Nút phục hồi bên cạnh nút xóa */}
                                        <button
                                          type="button"
                                          onClick={() => handleRestoreLastDeletedSubItem(lesson.id)}
                                          disabled={!hasDeletedItems && !defaultSubItems}
                                          className={`p-1.5 rounded transition-all flex items-center justify-center ${
                                            hasDeletedItems 
                                              ? 'text-amber-600 hover:text-amber-800 hover:bg-amber-100 cursor-pointer shadow-2xs' 
                                              : 'text-slate-300 cursor-not-allowed opacity-40'
                                          }`}
                                          title={
                                            hasDeletedItems 
                                              ? `Phục hồi nội dung vừa xóa nhầm (${lessonDeletedHistory.length} mục có thể phục hồi)`
                                              : "Phục hồi: Chưa có mục nào bị xóa trong bài này"
                                          }
                                        >
                                          <RotateCcw className="w-3.5 h-3.5" />
                                        </button>

                                        {/* Nút xóa */}
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveSubItem(lesson.id, idx)}
                                          className="text-slate-400 hover:text-rose-500 hover:bg-rose-50 p-1.5 rounded transition-colors cursor-pointer"
                                          title="Bỏ chọn (không đưa vào ma trận)"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Thanh phục hồi các mục đã xóa nhầm */}
                              {hasDeletedItems && (
                                <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200/90 text-xs flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 text-amber-900 font-semibold">
                                    <RotateCcw className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                    <span>Mục đã xóa nhầm ({lessonDeletedHistory.length}):</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {lessonDeletedHistory.map((del, dIdx) => (
                                      <button
                                        key={dIdx}
                                        type="button"
                                        onClick={() => handleRestoreSpecificDeletedItem(lesson.id, dIdx)}
                                        className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-amber-300 hover:border-emerald-400 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer group"
                                        title="Bấm để phục hồi mục này trở lại bài học"
                                      >
                                        <RotateCcw className="w-3 h-3 text-amber-600 group-hover:text-emerald-600" />
                                        <span className="max-w-[200px] truncate">{del.item}</span>
                                        <span className="text-emerald-700 font-bold ml-0.5">+ Phục hồi</span>
                                      </button>
                                    ))}
                                    {defaultSubItems && (
                                      <button
                                        type="button"
                                        onClick={() => handleRestoreDefaultSubItems(lesson.id)}
                                        className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-md text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1"
                                        title="Khôi phục lại toàn bộ danh sách đề mục chuẩn theo SGK"
                                      >
                                        <RefreshCw className="w-3 h-3 text-amber-700" />
                                        Khôi phục gốc SGK
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* Trường hợp danh sách mục trống (đã xóa hết) */}
                              {(!lesson.subItems || lesson.subItems.length === 0) && (
                                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center justify-between text-xs text-rose-800">
                                  <span>Bài học này chưa có mục kiến thức nào (đã xóa hết).</span>
                                  <div className="flex items-center gap-2">
                                    {hasDeletedItems && (
                                      <button
                                        type="button"
                                        onClick={() => handleRestoreLastDeletedSubItem(lesson.id)}
                                        className="px-2.5 py-1 bg-white border border-rose-300 hover:bg-rose-100 text-rose-800 font-bold rounded text-xs flex items-center gap-1 cursor-pointer"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                                        Phục hồi mục vừa xóa
                                      </button>
                                    )}
                                    {defaultSubItems && (
                                      <button
                                        type="button"
                                        onClick={() => handleRestoreDefaultSubItems(lesson.id)}
                                        className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded text-xs flex items-center gap-1 cursor-pointer shadow-xs"
                                      >
                                        <RefreshCw className="w-3.5 h-3.5" />
                                        Khôi phục gốc SGK ({defaultSubItems.length} mục)
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* Add subitem input */}
                              <div className="flex items-center gap-2 pt-1">
                                <input
                                  type="text"
                                  placeholder="Thêm mục chi tiết mới (Nhấn Enter)..."
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      handleAddSubItem(lesson.id, (e.target as HTMLInputElement).value);
                                      (e.target as HTMLInputElement).value = '';
                                    }
                                  }}
                                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs outline-none focus:border-indigo-500 bg-white"
                                />
                                <span className="text-[10px] text-slate-400 font-medium">Nhấn Enter</span>
                              </div>

                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Add Custom Lesson */}
                  <div className="flex items-center gap-2 p-3 bg-indigo-50/50 border border-indigo-100 rounded-xl">
                    <input
                      type="text"
                      value={newLessonName}
                      onChange={(e) => setNewLessonName(e.target.value)}
                      placeholder="Thêm bài học mới hoặc chủ đề tự chọn..."
                      className="flex-1 px-3.5 py-2 rounded-lg border border-indigo-200 text-xs outline-none focus:border-indigo-500 bg-white"
                    />
                    <button
                      onClick={handleAddLesson}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm bài</span>
                    </button>
                  </div>
                </div>

                {/* Extra requirements textarea */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                      Ghi chú / Yêu cầu bổ sung cho ma trận (Tùy chọn)
                    </label>
                    <span className="text-[11px] text-indigo-600 font-semibold">
                      Hỗ trợ tùy chỉnh tỉ lệ điểm: 40% - 30% - 30%, 5:3:2, 50% - 30% - 20%...
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={extraRequirements}
                    onChange={(e) => setExtraRequirements(e.target.value)}
                    placeholder="VD: Biết 40%, Hiểu 30%, Vận dụng 30% (hoặc tỉ lệ 5:3:2, 4:3:3, chú trọng thực tiễn...)"
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 text-xs focus:border-indigo-500 outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-[11px] text-slate-500 font-medium">Tùy chọn nhanh tỉ lệ điểm:</span>
                    <button
                      type="button"
                      onClick={() => setExtraRequirements('Biết 40%, Hiểu 30%, Vận dụng 30%')}
                      className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded text-[11px] font-bold transition-colors cursor-pointer border border-indigo-200"
                    >
                      4:3:3 (Biết 40% - Hiểu 30% - Vận dụng 30%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setExtraRequirements('Biết 50%, Hiểu 30%, Vận dụng 20%')}
                      className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded text-[11px] font-bold transition-colors cursor-pointer border border-emerald-200"
                    >
                      5:3:2 (Biết 50% - Hiểu 30% - Vận dụng 20%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setExtraRequirements('Biết 30%, Hiểu 40%, Vận dụng 30%')}
                      className="px-2 py-0.5 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded text-[11px] font-bold transition-colors cursor-pointer border border-purple-200"
                    >
                      3:4:3 (Biết 30% - Hiểu 40% - Vận dụng 30%)
                    </button>
                  </div>
                </div>

                {/* Footer Buttons */}
                <div className="pt-4 flex items-center justify-between border-t border-slate-100">
                  <button
                    onClick={() => setCurrentStep(1)}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                  >
                    ← Quay lại Bước 1
                  </button>

                  <button
                    onClick={handleGenerate}
                    disabled={isGenerating}
                    className="flex items-center gap-2 px-8 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white font-extrabold text-sm shadow-xl hover:shadow-indigo-500/20 transition-all cursor-pointer"
                  >
                    {isGenerating ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Đang tính toán phân bổ {targetTotalCommands} lệnh...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>
                          {editingConfigId 
                            ? 'CẬP NHẬT & TÁI TẠO MA TRẬN' 
                            : isPeriodic1011 
                              ? 'TẠO MA TRẬN ĐỀ (27 LỆNH - CÓ TỰ LUẬN)' 
                              : 'TẠO MA TRẬN ĐỀ (40 LỆNH HỎI)'}
                        </span>
                      </>
                    )}
                  </button>
                </div>

              </div>
            )}

          </div>
        )}
      </div>

      {/* Result Matrix Display */}
      {matrixData && (
        <div id="matrix-result-anchor">
          <MatrixDisplay
            data={matrixData}
            onUpdateMatrixData={(updated) => setMatrixData(updated)}
            onUpdateExtraRequirements={handleApplyExtraRequirements}
            onTransferToExam={(data) => {
              const fullData = {
                ...data,
                name: editingConfigName || data.name || (activeGrade === 'Tự do' ? `Ma trận Tự do ${examType}` : `Ma trận khối ${activeGrade} ${examType}`)
              };
              onTransferToExam(fullData);
            }}
            onSaveConfig={handleSaveConfig}
            onEditMatrix={() => {
              setShowEditor(true);
              setCurrentStep(2);
              setExpandAllLessons(true);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </div>
      )}

    </div>
  );
};
