import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  FileText, Plus, Trash2, Download, Building2, Package, Hash, ChevronRight, CheckCircle2, Sparkles, Upload, Loader2, LogOut, History, Search, Settings2, X, Type, Camera, Lock, Shield
} from 'lucide-react';
import { generateContract as generateSalesContract, ContractData, PartyInfo } from './services/contractGenerator';
import { generateContract as generateLoanContract } from './services/contractGenerator_loan';
import type { RenewalSurveyImage } from './services/renewalSurveyGenerator';
import type { RenewalLedgerRow } from './services/renewalLedgerRecognition';
import { identifyPartyA } from './services/aiService';
import { User as FirebaseUser } from 'firebase/auth';
import { LOGO_BASE64 } from './constants';
import HiddenLogin, { AdminPanel } from './components/HiddenLogin';
import UserManagerContent from './components/UserManagerContent';
import { 
  CustomerWithMemory,
  PurchaseRecord,
  subscribeToCustomersMemory, 
  saveOrUpdateCustomerMemory,
  getCustomersMemory,
  CatalogProduct,
  subscribeToCatalogProducts,
  UserProfile,
  subscribeToUserProfile,
  exportContractDataCSV
} from './services/userService';
import { Timestamp } from 'firebase/firestore';

const initialParty: PartyInfo = {
  name: '', taxId: '', bank: '', account: '', bankCode: '', address: '', phone: '', signatory: '', signatoryPhone: '', email: ''
};

const partyBDefaults: PartyInfo = {
  name: '法奥（苏州）机器人技术股份有限公司',
  taxId: '91320505MA1Y65M22T',
  bank: '交通银行苏州高新区狮山支行',
  account: '325060430018800021537',
  bankCode: '325060430018',
  address: '江苏省苏州市高新区竹园路209号中国苏州创业园2号楼',
  phone: '0512-67313593',
  signatory: '王悦',
  signatoryPhone: '1516938952',
  email: 'wangyue@frtech.fr'
};

// 高精度版价格加价
const PRECISION_PRICE_DELTA = 2000;

export default function App() {
  const [data, setData] = useState<ContractData>({
    contractNumber: 'FS26-A0',
    signingDate: new Date().toISOString().split('T')[0],
    partyA: { ...initialParty },
    partyB: { ...partyBDefaults },
    products: [{ name: '', unit: '台', quantity: 1, unitPriceIncTax: 0, taxRate: 0.13, remarks: '标准机，不含示教器' }],
    deliveryDays: 30,
    completionDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    paymentDays: 5,
    warrantyMonths: 12,
    customLogo: undefined,
    deliveryLocation: '甲方',
    deliveryAddress: '',
    contractType: 'sales',
    salesContractMode: 'standard',
    loanConversionOriginalContractNumber: '',
    loanConversionDepositDescription: '免押金',
    loanConversionProductDescription: '',
    loanStartDate: new Date().toISOString().split('T')[0],
    loanEndDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    equipmentAmount: 0,
    equipmentDeposit: 0,
    originalContractNumber: '',
    originalLoanStartDate: '',
    originalLoanEndDate: '',
    renewalEndDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    renewalUsageStatus: '使用中',
    renewalIndustry: '一般工业',
    renewalIndustryOther: '',
    renewalApplicationScene: '',
    renewalDepartment: '',
    renewalSalesperson: '',
    renewalLedgerRemarks: ''
  });

  // Auth & Memory State
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  // 初始化：检查本地 Session
  useEffect(() => {
    const savedUser = localStorage.getItem('auth_user');
    if (savedUser && !user) {
      try {
        const u = JSON.parse(savedUser);
        console.log('Restored session from localStorage:', u);
        setUser(u as unknown as FirebaseUser);
      } catch (e) {
        console.error('Failed to parse saved user:', e);
      }
    }
  }, [user]);
  const [customers, setCustomers] = useState<CustomerWithMemory[]>([]);
  const [historyStatus, setHistoryStatus] = useState('');
  const [historyLoadError, setHistoryLoadError] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  // 联系人AI识别
  const [showContactAi, setShowContactAi] = useState(false);
  const [contactAiText, setContactAiText] = useState('');
  const [isParsingContact, setIsParsingContact] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showUserManager, setShowUserManager] = useState(false);
  const [showProductManager, setShowProductManager] = useState(false);
  // 产品目录
  const [catalogProducts, setCatalogProducts] = useState<CatalogProduct[]>([]);

  const [isGenerating, setIsGenerating] = useState(false);
  const [isIdentifying, setIsIdentifying] = useState(false);
  const [identifyError, setIdentifyError] = useState('');
  const [showTemplateSettings, setShowTemplateSettings] = useState(false);
  const [renewalImages, setRenewalImages] = useState<RenewalSurveyImage[]>([]);
  const [renewalLedgerRows, setRenewalLedgerRows] = useState<RenewalLedgerRow[]>([]);
  const [renewalLedgerStatus, setRenewalLedgerStatus] = useState('');
  const [isRecognizingRenewalLedger, setIsRecognizingRenewalLedger] = useState(false);
  const [step, setStep] = useState(1);
  const [ocrSummary, setOcrSummary] = useState('');
  const [verifySummary, setVerifySummary] = useState<React.ReactNode>('');
  // 识别模式：'image'=图片上传  'text'=文字粘贴
  const [identifyMode, setIdentifyMode] = useState<'image' | 'text'>('image');
  const [pasteText, setPasteText] = useState('');

  // 诊断信息：帮助验证部署环境
  useEffect(() => {
    console.log('--- System Diagnostic ---');
    console.log('User status:', user ? 'Logged in' : 'Not logged in');
    console.log('Admin status:', isAdmin);
    console.log('Tencent ID Configured:', !!import.meta.env.VITE_TENCENT_SECRET_ID);
    console.log('--- End Diagnostic ---');
  }, [user, isAdmin]);

  useEffect(() => {
    if (!user) {
      setCustomers([]);
      return;
    }
    let isMounted = true;
    const unsubscribe = subscribeToCustomersMemory((data) => {
      if (isMounted) { setCustomers(data); setHistoryLoadError(''); }
    }, (error) => {
      if (isMounted) setHistoryLoadError(error instanceof Error ? error.message : '历史记录读取失败');
    });
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [user]);

  // 订阅产品目录
  useEffect(() => {
    let isMounted = true;
    const unsubscribe = subscribeToCatalogProducts((data) => {
      if (isMounted) setCatalogProducts(data);
    });
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [user]);

  // 订阅当前用户 Profile
  useEffect(() => {
    if (!user) {
      setUserProfile(null);
      return;
    }
    const unsubscribe = subscribeToUserProfile(user.uid, (profile) => {
      setUserProfile(profile);
    });
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (userProfile) {
      setIsAdmin(userProfile.isAdmin || user?.email === 'admin@fairino.com');
    }
  }, [userProfile, user]);

  // 用 useCallback 稳定传给 HiddenLogin 的回调
  const handleLogin = useCallback((u: FirebaseUser, admin: boolean) => {
    setUser(u);
    setIsAdmin(admin);
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('auth_user');
    localStorage.removeItem('auth_token');
    setUser(null);
    setUserProfile(null);
    setIsAdmin(false);
    setCustomers([]);
  }, []);

  const updatePartyA = (field: keyof PartyInfo, value: string) => {
    setData(prev => ({ ...prev, partyA: { ...prev.partyA, [field]: value } }));
  };

  const updatePartyB = (field: keyof PartyInfo, value: string) => {
    setData(prev => ({ ...prev, partyB: { ...prev.partyB, [field]: value } }));
  };

  // 客户信息统一存储在partyA中，无论哪种合同类型
  const getEditableParty = () => {
    return data.partyA;
  };

  // 统一更新partyA（客户信息）
  const updateEditableParty = (field: keyof PartyInfo, value: string) => {
    updatePartyA(field, value);
  };

  const selectCustomer = (customer: CustomerWithMemory) => {
    // 找到默认联系人
    const defaultContact = customer.contacts?.find(c => c.isDefault) || customer.contacts?.[0];
    // 找到默认收货地址
    const defaultAddress = customer.deliveryAddresses?.find(a => a.isDefault) || customer.deliveryAddresses?.[0];
    
    setData(prev => ({
      ...prev,
      partyA: {
        ...prev.partyA,
        name: customer.name,
        shortName: customer.shortName,
        taxId: customer.taxId,
        address: customer.address || '',
        phone: customer.phone || '',
        bank: customer.bank || '',
        account: customer.account || '',
        bankCode: customer.bankCode || '',
        signatory: defaultContact?.name || '',
        signatoryPhone: defaultContact?.phone || '',
        email: defaultContact?.email || customer.email || '',
      },
      // 如果有默认收货地址，自动填充交货地址
      deliveryAddress: defaultAddress?.address || '',
    }));
    setShowHistory(false);
  };

  const selectContract = (customer: CustomerWithMemory, record: PurchaseRecord) => {
    if (data.contractType === 'renewal') {
      const source = record.contractData;
      const defaultContact = customer.contacts?.find(contact => contact.isDefault) || customer.contacts?.[0];
      const sourceProducts = source?.products?.length
        ? source.products
        : record.products.map(product => ({
            name: product.name,
            quantity: product.quantity,
            unit: product.unit,
            unitPriceIncTax: product.unitPrice,
            taxRate: 0.13,
            remarks: '',
          }));
      setData(prev => ({
        ...prev,
        partyA: source?.partyA || {
          ...prev.partyA,
          name: customer.name,
          shortName: customer.shortName,
          taxId: customer.taxId,
          address: customer.address || '',
          phone: customer.phone || '',
          bank: customer.bank || '',
          account: customer.account || '',
          bankCode: customer.bankCode || '',
          signatory: defaultContact?.name || '',
          signatoryPhone: defaultContact?.phone || '',
          email: defaultContact?.email || customer.email || '',
        },
        products: sourceProducts.slice(0, 4),
        originalContractNumber: record.contractNumber,
        originalLoanStartDate: source?.loanStartDate || record.date.toDate().toLocaleDateString('en-CA'),
        originalLoanEndDate: source?.loanEndDate || '',
        deliveryAddress: source?.deliveryAddress || prev.deliveryAddress,
      }));
      setShowHistory(false);
      return;
    }

    if (record.contractData) {
      setData(record.contractData);
    } else {
      selectCustomer(customer);
      setData(prev => ({
        ...prev,
        contractNumber: record.contractNumber,
        signingDate: record.date.toDate().toLocaleDateString('en-CA'),
        products: record.products.map(product => ({
          name: product.name, quantity: product.quantity, unit: product.unit,
          unitPriceIncTax: product.unitPrice, taxRate: 0.13, remarks: '',
        })),
      }));
    }
    setShowHistory(false);
  };

  const handleAiIdentify = async (input: string | { data: string, mimeType: string }) => {
    setIsIdentifying(true);
    setOcrSummary('');
    setVerifySummary('');
    setIdentifyError('');
    try {
      const identified = await identifyPartyA(input);
      const newPartyA = {
        ...data.partyA,
        ...identified
      };
      setData(prev => ({
        ...prev,
        partyA: newPartyA
      }));

      // Build OCR summary
      const parts: string[] = [];
      if (identified.name) parts.push('公司：' + identified.name);
      if (identified.taxId) parts.push('信用代码：' + identified.taxId);
      if (identified.signatory) parts.push('法人：' + identified.signatory);
      if (identified.address) parts.push('地址：' + identified.address);
      setOcrSummary(parts.length ? '✅ ' + parts.join('  |  ') : '');

      // Build AI verify summary (混元校验)
      if (identified.verifyResult) {
        const vr = identified.verifyResult;
        const checkItems = [
          { label: '公司名称', valid: vr.checks.nameValid, desc: vr.checks.nameCheck },
          { label: '信用代码', valid: vr.checks.taxIdValid, desc: vr.checks.taxIdCheck },
          { label: '法人姓名', valid: vr.checks.legalPersonValid, desc: vr.checks.legalPersonCheck },
          { label: '企业地址', valid: vr.checks.addressValid, desc: vr.checks.addressCheck },
        ];

        const isPass = vr.verified;
        setVerifySummary(
          <div className={`rounded-xl border p-4 text-sm space-y-2 ${isPass ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
            <div className="font-semibold flex items-center gap-2">
              {isPass ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <X className="w-4 h-4 text-amber-600" />}
              AI 智能校验 — {isPass ? '通过' : '存在问题'}（置信度 {vr.confidence}%）
            </div>
            <div className="space-y-1">
              {checkItems.map(item => (
                <div key={item.label} className="flex items-start gap-2 text-xs">
                  <span className={item.valid ? 'text-emerald-600' : 'text-amber-600'}>
                    {item.valid ? '✅' : '⚠️'}
                  </span>
                  <span className="text-slate-600">
                    <span className="font-medium">{item.label}：</span>
                    {item.desc}
                  </span>
                </div>
              ))}
            </div>
            {vr.summary && (
              <div className="text-slate-500 text-xs pt-1 border-t border-slate-100 mt-1">
                💡 {vr.summary}
              </div>
            )}
          </div>
        );
      } else {
        setVerifySummary('');
      }
      
      // Auto-save to memory if logged in
      if (user && identified.name && identified.taxId) {
        await saveOrUpdateCustomerMemory({
          name: identified.name,
          shortName: identified.shortName,
          taxId: identified.taxId,
          address: identified.address || '',
          phone: identified.phone || '',
          bank: identified.bank || '',
          account: identified.account || '',
          bankCode: identified.bankCode || '',
          email: identified.email || '',
          contacts: identified.signatory ? [{
            name: identified.signatory,
            phone: identified.signatoryPhone || '',
            email: identified.email || '',
            isDefault: true,
          }] : [],
          deliveryAddresses: [],
          purchaseHistory: [],
        });
      }

    } catch (err) {
      const msg = err instanceof Error ? err.message : '识别失败，请稍后重试';
      setIdentifyError(msg);
      console.error('AI识别失败:', err);
    } finally {
      setIsIdentifying(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setIdentifyError('');
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = (reader.result as string).split(',')[1];
        handleAiIdentify({ data: base64, mimeType: file.type });
      };
      reader.readAsDataURL(file);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result as string;
        setData(prev => ({ ...prev, customLogo: base64 }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRenewalImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter(file => file.type.startsWith('image/'));
    const remaining = Math.max(0, 3 - renewalImages.length);
    const selected = files.slice(0, remaining);
    const additions = await Promise.all(selected.map(file => new Promise<RenewalSurveyImage>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ name: file.name, dataUrl: String(reader.result) });
      reader.onerror = () => reject(reader.error || new Error(`无法读取图片：${file.name}`));
      reader.readAsDataURL(file);
    })));
    setRenewalImages(prev => [...prev, ...additions].slice(0, 3));
    e.target.value = '';
  };

  const applyRenewalLedgerRow = (row: RenewalLedgerRow) => {
    const normalizedCustomerName = row.customerName.replace(/\s+/g, '');
    const rememberedCustomer = normalizedCustomerName
      ? customers.find(customer => (
          customer.name.replace(/\s+/g, '') === normalizedCustomerName
          || customer.shortName?.replace(/\s+/g, '') === normalizedCustomerName
        ))
      : undefined;
    const rememberedContact = rememberedCustomer?.contacts?.find(contact => contact.isDefault)
      || rememberedCustomer?.contacts?.[0];
    setData(prev => {
      const firstProduct = prev.products[0] || {
        name: '', unit: '台', quantity: 1, unitPriceIncTax: 0, taxRate: 0.13, remarks: '',
      };
      const customerChanged = Boolean(row.customerName && row.customerName !== prev.partyA.name);
      const recognizedParty = rememberedCustomer ? {
        name: rememberedCustomer.name,
        shortName: rememberedCustomer.shortName,
        taxId: rememberedCustomer.taxId,
        address: rememberedCustomer.address || '',
        phone: rememberedCustomer.phone || '',
        bank: rememberedCustomer.bank || '',
        account: rememberedCustomer.account || '',
        bankCode: rememberedCustomer.bankCode || '',
        signatory: rememberedContact?.name || '',
        signatoryPhone: rememberedContact?.phone || '',
        email: rememberedContact?.email || rememberedCustomer.email || '',
      } : customerChanged ? { ...initialParty, name: row.customerName } : {
        ...prev.partyA,
        name: row.customerName || prev.partyA.name,
      };
      return {
        ...prev,
        partyA: recognizedParty,
        originalContractNumber: row.contractNumber || prev.originalContractNumber,
        originalLoanStartDate: row.loanDate || row.transferDate || prev.originalLoanStartDate,
        originalLoanEndDate: row.returnDate || prev.originalLoanEndDate,
        renewalDepartment: row.department || prev.renewalDepartment,
        renewalSalesperson: row.salesperson || prev.renewalSalesperson,
        renewalLedgerRemarks: row.remarks || prev.renewalLedgerRemarks,
        products: [{
          ...firstProduct,
          name: row.model || firstProduct.name,
          equipmentSerialNumber: row.serialNumber || firstProduct.equipmentSerialNumber,
          quantity: row.quantity || firstProduct.quantity,
          remarks: row.remarks || firstProduct.remarks,
        }, ...prev.products.slice(1)],
      };
    });
    setRenewalLedgerStatus(`已填入：${row.customerName || row.model || row.contractNumber}`);
  };

  const handleRenewalLedgerUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setRenewalLedgerStatus('截图不能超过 10MB。');
      return;
    }
    setIsRecognizingRenewalLedger(true);
    setRenewalLedgerRows([]);
    setRenewalLedgerStatus('正在识别台账截图…');
    try {
      const { identifyRenewalLedgerScreenshot, prepareRenewalLedgerScreenshot } = await import('./services/renewalLedgerRecognition');
      const imageBase64 = await prepareRenewalLedgerScreenshot(file);
      const rows = await identifyRenewalLedgerScreenshot(imageBase64);
      setRenewalLedgerRows(rows);
      if (rows.length === 1) {
        applyRenewalLedgerRow(rows[0]);
      } else {
        setRenewalLedgerStatus(`识别到 ${rows.length} 条记录，请选择本次续借对应的一条。`);
      }
    } catch (error) {
      setRenewalLedgerStatus(error instanceof Error ? error.message : '台账截图识别失败，请稍后重试。');
    } finally {
      setIsRecognizingRenewalLedger(false);
    }
  };

  const handleProductChange = (index: number, field: string, value: string | number) => {
    setData(prev => {
      const newProducts = [...prev.products];
      newProducts[index] = { ...newProducts[index], [field]: value };
      return { ...prev, products: newProducts };
    });
  };

  const addProduct = () => setData(prev => {
    if (prev.contractType === 'renewal' && prev.products.length >= 4) return prev;
    return {
      ...prev,
      products: [...prev.products, { name: '', unit: '台', quantity: 1, unitPriceIncTax: 0, taxRate: 0.13, remarks: '标准机，不含示教器' }],
    };
  });
  const removeProduct = (index: number) => { if (data.products.length > 1) setData(prev => ({ ...prev, products: prev.products.filter((_, i) => i !== index) })); };

  const handleGenerate = async () => {
    if (
      data.contractType === 'sales'
      && data.salesContractMode === 'loan-conversion'
      && !data.loanConversionOriginalContractNumber?.trim()
    ) {
      setStep(2);
      alert('请先填写原借用合同号。');
      return;
    }
    setIsGenerating(true);
    setHistoryStatus('');
    console.log('Starting contract generation...', data);
    try {
      // 根据合同类型调用不同生成器。下载是主流程，不能被客户档案保存失败挡住。
      if (data.contractType === 'sales') {
        await generateSalesContract(data);
      } else if (data.contractType === 'loan') {
        const loanData = {
          ...data,
          equipmentAmount: data.products[0]?.unitPriceIncTax || 0,
          equipmentDeposit: totalAmount,
        };
        await generateLoanContract(loanData);
      } else {
        const [{ generateRenewalAgreement }, { generateRenewalSurvey }] = await Promise.all([
          import('./services/contractGenerator_renewal'),
          import('./services/renewalSurveyGenerator'),
        ]);
        await Promise.all([
          generateRenewalAgreement(data),
          generateRenewalSurvey(data, renewalImages),
        ]);
      }
      console.log('Contract generation successful');

      // Store the customer and complete contract in one write, for both contract types.
      if (user && data.partyA.name.trim()) {
        try {
          await saveOrUpdateCustomerMemory({
            name: data.partyA.name,
            shortName: data.partyA.shortName,
            taxId: data.partyA.taxId,
            address: data.partyA.address,
            phone: data.partyA.phone,
            bank: data.partyA.bank,
            account: data.partyA.account,
            bankCode: data.partyA.bankCode || '',
            email: data.partyA.email || '',
            contacts: data.partyA.signatory ? [{
              name: data.partyA.signatory,
              phone: data.partyA.signatoryPhone || '',
              email: data.partyA.email,
              isDefault: true,
            }] : [],
            deliveryAddresses: data.deliveryAddress ? [{
              id: Date.now().toString(),
              name: '默认地址',
              address: data.deliveryAddress,
              contactName: data.partyA.signatory || '',
              contactPhone: data.partyA.signatoryPhone || '',
              isDefault: true,
            }] : [],
            purchaseHistory: [{
              id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
              contractNumber: data.contractNumber,
              date: Timestamp.fromDate(new Date(data.signingDate + 'T00:00:00')),
              products: data.products.map(p => ({ name: p.name, quantity: p.quantity, unitPrice: p.unitPriceIncTax, unit: p.unit })),
              totalAmount: data.contractType === 'renewal' ? 0 : totalAmount,
              contractData: data,
            }],
          });

          setCustomers(await getCustomersMemory());
          setHistoryStatus('合同已下载，历史记录已保存');
        } catch (saveError) {
          console.warn('合同已生成，但客户档案或采购记录保存失败:', saveError);
          setHistoryStatus('合同已下载；' + (saveError instanceof Error ? saveError.message : '历史记录保存失败'));
          setCustomers(await getCustomersMemory().catch(() => []));
        }
      } else {
        setHistoryStatus(user ? '合同已下载；未填写客户名称，未保存历史' : '合同已下载；登录后才能保存历史记录');
      }
    } catch (error) { 
      console.error('Contract generation failed:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      alert(`生成文件失败：${errorMessage}`);
    } finally { 
      setIsGenerating(false); 
    }
  };

  const totalAmount = data.products.reduce((sum, p) => sum + p.quantity * p.unitPriceIncTax, 0);

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 font-sans p-4 md:p-8">
      <div className="max-w-5xl mx-auto">
        {historyStatus && <p role="status" className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{historyStatus}</p>}
        <header className="mb-8 bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          {/* 顶部主区域 */}
          <div className="flex flex-col gap-5 border-b border-slate-100 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
            {/* 品牌与系统名称分行，避免与操作区争抢横向空间。 */}
            <div className="flex min-w-0 flex-col items-start gap-2 lg:flex-shrink-0">
              <img 
                src={data.customLogo || LOGO_BASE64} 
                alt="Logo" 
                className="h-auto max-h-8 w-full max-w-[320px] object-contain object-left"
                referrerPolicy="no-referrer" 
              />
              <span className="text-xs font-medium tracking-wider text-slate-500">智能合同系统</span>
            </div>

            {/* 右侧操作区 */}
            <div className="flex w-full flex-wrap items-center gap-1 sm:gap-3 lg:w-auto lg:justify-end">
              {isAdmin && (
                <button 
                  onClick={async () => {
                    setIsExporting(true);
                    try {
                      await exportContractDataCSV();
                    } catch (err) {
                      alert(err instanceof Error ? err.message : '导出失败');
                    } finally {
                      setIsExporting(false);
                    }
                  }}
                  disabled={isExporting}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 hover:bg-emerald-100 rounded-xl transition-all border border-emerald-100"
                  title="导出全量数据"
                >
                  {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  <span>数据导出</span>
                </button>
              )}
              {isAdmin && (
                <button
                  onClick={() => setShowProductManager(true)}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold text-purple-600 bg-purple-50 hover:bg-purple-100 rounded-xl transition-all border border-purple-100"
                  title="产品库管理"
                >
                  <Package className="w-4 h-4" />
                  <span>产品库</span>
                </button>
              )}
              {isAdmin && (
                <button 
                  onClick={() => setShowUserManager(true)}
                  className="p-2 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all"
                  title="用户管理"
                >
                  <Shield className="w-5 h-5" />
                </button>
              )}
              <button 
                onClick={() => setShowTemplateSettings(true)}
                className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all"
                title="模板设置"
              >
                <Settings2 className="w-5 h-5" />
              </button>
              <div className="hidden h-7 w-px bg-slate-200 sm:block" />
              {user ? (
                <div className="ml-auto flex min-w-0 items-center gap-2 lg:ml-1">
                  <div className="hidden min-w-0 text-right sm:block">
                    <p className="max-w-32 truncate text-xs font-semibold text-slate-700" title={user.displayName || user.email || undefined}>{user.displayName || user.email}</p>
                    <p className="text-[10px] text-slate-400">{isAdmin ? '管理员' : '已登录'}</p>
                  </div>
                  <button onClick={handleLogout} className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all" title="退出登录">
                    <LogOut className="w-5 h-5" />
                  </button>
                </div>
              ) : (
                <div className="text-xs text-slate-400">未登录</div>
              )}
            </div>
          </div>

          {!user ? (
            <div className="p-12 text-center h-[50vh] flex flex-col items-center justify-center">
              <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mb-6">
                <Lock className="w-10 h-10 text-slate-400" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 mb-2">系统受限</h2>
              <p className="text-slate-500 max-w-sm mx-auto mb-8">
                本系统为内部使用，请点击右下角的小点进行注册或登录。
              </p>
            </div>
          ) : userProfile && !userProfile.approved && !isAdmin ? (
            <div className="p-12 text-center h-[50vh] flex flex-col items-center justify-center">
              <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center mb-6">
                <Shield className="w-10 h-10 text-amber-500" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 mb-2">等待管理员审核</h2>
              <p className="text-slate-500 max-w-sm mx-auto mb-4">
                您的账号 ({user.email}) 已注册成功，但尚未通过管理员审核。
              </p>
              <p className="text-sm text-slate-400 mb-8">
                请联系管理员授权通过，在此期间功能暂时不可用。
              </p>
              <button onClick={handleLogout} className="px-6 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-xl transition-all">
                退出登录
              </button>
            </div>
          ) : (
            <>
              {/* 合同类型选择 */}
              <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                  <span className="shrink-0 text-sm font-medium text-slate-600">合同类型：</span>
                  <div className="grid w-full grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-white p-1 sm:w-auto sm:gap-2">
                    <button
                      onClick={() => setData(prev => ({ ...prev, contractType: 'sales', contractNumber: 'FS26-A0' }))}
                      className={`whitespace-nowrap rounded-md px-2 py-1.5 text-sm font-medium transition-all sm:px-4 ${
                        data.contractType === 'sales' 
                          ? 'bg-blue-600 text-white shadow-sm' 
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      销售合同
                    </button>
                    <button
                      onClick={() => setData(prev => ({ ...prev, contractType: 'loan', contractNumber: 'FO26-A0' }))}
                      className={`whitespace-nowrap rounded-md px-2 py-1.5 text-sm font-medium transition-all sm:px-4 ${
                        data.contractType === 'loan' 
                          ? 'bg-blue-600 text-white shadow-sm' 
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      借用合同
                    </button>
                    <button
                      onClick={() => setData(prev => ({ ...prev, contractType: 'renewal', contractNumber: 'F026-A0' }))}
                      className={`whitespace-nowrap rounded-md px-2 py-1.5 text-sm font-medium transition-all sm:px-4 ${
                        data.contractType === 'renewal'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      续借合同
                    </button>
                  </div>
                </div>
                <div className="text-xs text-slate-400 sm:text-right">
                  {data.contractType === 'sales'
                    ? data.salesContractMode === 'loan-conversion' ? '产品采购合同 · 借用转销售' : '产品采购合同'
                    : data.contractType === 'loan'
                      ? '产品借用合同'
                      : '续借补充协议 + 借用调研表'}
                </div>
              </div>

              {/* 步骤条 */}
              <div className="px-6 py-3 bg-slate-50/60 flex items-center gap-1">
                {[1, 2, 3].map(s => {
                  const labels = ['客户信息', '合同条款', '产品清单'];
                  const isActive = step === s;
                  const isDone = step > s;
                  return (
                    <React.Fragment key={s}>
                      <button
                        onClick={() => s < step && setStep(s)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-all
                          ${isActive ? 'bg-white text-blue-600 shadow-sm border border-blue-100' : 
                            isDone ? 'text-slate-400 hover:text-blue-500 cursor-pointer' : 
                            'text-slate-300 cursor-default'}`}
                      >
                        <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs border-2 flex-shrink-0
                          ${isActive ? 'border-blue-500 bg-blue-500 text-white' : 
                            isDone ? 'border-slate-300 bg-slate-100 text-slate-400' : 
                            'border-slate-200 text-slate-300'}`}>
                          {s}
                        </span>
                        <span>{labels[s-1]}</span>
                      </button>
                      {s < 3 && <ChevronRight className="w-4 h-4 text-slate-200 flex-shrink-0" />}
                    </React.Fragment>
                  );
                })}
              </div>
            </>
          )}
        </header>

        {user && (userProfile?.approved || isAdmin) && (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          <div className="lg:col-span-3 space-y-6">
            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div key="step1" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="bg-white rounded-2xl p-8 shadow-sm border border-slate-100">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-bold flex items-center gap-2">
                      <Building2 className="text-blue-600" /> 
                      客户详细资料
                      <span className="text-xs font-normal text-slate-400 ml-2">
                        {data.contractType === 'sales' ? '（销售合同中为甲方）' : `（${data.contractType === 'loan' ? '借用' : '续借'}合同中为乙方）`}
                      </span>
                    </h2>
                    <div className="flex items-center gap-3">
                      {user && (
                        <button 
                          onClick={() => setShowHistory(!showHistory)}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${showHistory ? 'bg-blue-600 text-white' : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'}`}
                        >
                          <History className="w-4 h-4" /> 历史记录
                        </button>
                      )}
                      <span className="text-xs text-slate-400 bg-slate-50 px-2 py-1 rounded-md border border-slate-100">支持 AI 识别</span>
                    </div>
                  </div>

                  {/* History Selection Panel */}
                  <AnimatePresence>
                    {showHistory && user && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="mb-8 overflow-hidden"
                      >
                        <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200">
                          <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-bold text-slate-700 flex items-center gap-2">
                              <Search className="w-4 h-4" /> 搜索历史客户
                            </h3>
                            <input 
                              type="text"
                              value={searchTerm}
                              onChange={e => setSearchTerm(e.target.value)}
                              placeholder="输入公司名称搜索..."
                              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none w-48"
                            />
                          </div>
                          {historyLoadError && <p role="alert" className="mb-3 text-sm text-red-600">历史记录读取失败：{historyLoadError}，正在重试。</p>}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
                            {customers
                              .filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()))
                              .map(customer => (
                                <div
                                  key={customer.id}
                                  className="flex flex-col items-start p-4 bg-white border border-slate-100 rounded-xl hover:border-blue-400 hover:shadow-md transition-all text-left group"
                                >
                                  <button type="button" onClick={() => selectCustomer(customer)} className="text-sm font-bold text-slate-900 hover:text-blue-600">{customer.name}（填入客户）</button>
                                  <span className="text-[10px] text-slate-400 mt-1">税号: {customer.taxId || '未填写'}{customer.pendingSync ? ' · 待同步' : ''}</span>
                                  {customer.purchaseHistory?.map(record => (
                                    <button key={record.id || record.contractNumber} type="button" onClick={() => selectContract(customer, record)} className="mt-2 text-xs text-blue-600 hover:underline">
                                      调用合同 {record.contractNumber} · ¥{record.totalAmount.toLocaleString()}
                                    </button>
                                  ))}
                                </div>
                              ))}
                            {customers.length === 0 && !historyLoadError && (
                              <div className="col-span-2 py-8 text-center text-slate-400 text-sm">
                                暂无历史记录，登录并生成合同后将自动保存。
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* AI Identification Section */}
                  <div className="mb-8 p-6 bg-blue-50/50 rounded-2xl border border-blue-100/50">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-blue-600" />
                        <h3 className="text-sm font-bold text-blue-900">企业信息智能识别</h3>
                      </div>
                      {/* 模式切换 Tab */}
                      <div className="flex items-center gap-1 bg-white rounded-lg p-1 border border-blue-100">
                        {/* 环境变量状态指示器 */}
                        <div className="mr-2 px-2 py-1 rounded-md bg-slate-100 flex items-center gap-1.5 grayscale hover:grayscale-0 transition-all cursor-default" title={import.meta.env.VITE_TENCENT_SECRET_ID ? "API 密钥已配置" : "API 密钥未配置"}>
                          <div className={`w-1.5 h-1.5 rounded-full ${import.meta.env.VITE_TENCENT_SECRET_ID ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                          <span className="text-[10px] font-bold text-slate-500">API {import.meta.env.VITE_TENCENT_SECRET_ID ? 'READY' : 'MISSING'}</span>
                        </div>
                        <button
                          onClick={() => setIdentifyMode('image')}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                            identifyMode === 'image'
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          <Camera className="w-3.5 h-3.5" /> 图片识别
                        </button>
                        <button
                          onClick={() => setIdentifyMode('text')}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                            identifyMode === 'text'
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          <Type className="w-3.5 h-3.5" /> 文字识别
                        </button>
                      </div>
                    </div>

                    {identifyMode === 'image' ? (
                      /* 图片上传模式 */
                      <>
                        <div className="flex flex-col items-center justify-center border-2 border-dashed border-blue-200 rounded-xl bg-white hover:bg-blue-50 transition-all cursor-pointer relative group p-6">
                          <input 
                            type="file" 
                            accept="image/*" 
                            onChange={handleImageUpload}
                            className="absolute inset-0 opacity-0 cursor-pointer z-10"
                            disabled={isIdentifying}
                          />
                          {isIdentifying ? (
                            <div className="flex flex-col items-center gap-2">
                              <Loader2 className="w-8 h-8 text-blue-600 animate-spin" />
                              <span className="text-xs font-bold text-blue-600">正在智能解析中...</span>
                              <span className="text-[10px] text-blue-400 animate-pulse">检测到非标证照，正在启动混元 AI 深度提取</span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center gap-2">
                              <div className="p-3 bg-blue-50 rounded-full group-hover:scale-110 transition-transform">
                                <Upload className="w-6 h-6 text-blue-600" />
                              </div>
                              <span className="text-xs font-medium text-slate-500">点击上传图片（支持营业执照、开票资料截图、名片等）</span>
                            </div>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 mt-3 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> 支持识别营业执照、开票资料截图，自动提取公司全称、税号、银行账号等
                        </p>
                        {identifyError && (
                          <div className="mt-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-600 flex items-start gap-2">
                            <X className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                            <span>{identifyError}</span>
                          </div>
                        )}
                      </>
                    ) : (
                      /* 文字粘贴模式 */
                      <>
                        <textarea
                          value={pasteText}
                          onChange={e => { setPasteText(e.target.value); setIdentifyError(''); }}
                          placeholder={`粘贴企业信息文字，支持多种格式，例如：\n\n公司名称：武汉福艾利恩电气有限公司\n统一社会信用代码：91420100XXXXXXXX\n地址：武汉市洪山区...\n联系电话：027-XXXXXXXX\n\n或直接粘贴名片、工商登记页面的文字内容`}
                          rows={6}
                          disabled={isIdentifying}
                          className="w-full px-4 py-3 rounded-xl border border-blue-200 bg-white focus:ring-2 focus:ring-blue-500 outline-none text-sm text-slate-700 placeholder-slate-300 resize-none"
                        />
                        {identifyError && (
                          <div className="mt-2 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-600 flex items-start gap-2">
                            <X className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                            <span>{identifyError}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between mt-3">
                          <p className="text-[10px] text-slate-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> 支持名片、工商登记页、邮件签名等任意格式文字，AI 自动提取结构化信息
                          </p>
                          <button
                            onClick={() => pasteText.trim() && handleAiIdentify(pasteText.trim())}
                            disabled={isIdentifying || !pasteText.trim()}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                          >
                            {isIdentifying ? (
                              <><Loader2 className="w-3.5 h-3.5 animate-spin" /> 解析中...</>
                            ) : (
                              <><Sparkles className="w-3.5 h-3.5" /> AI 解析</>
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="md:col-span-2">
                        <label className="block text-sm text-slate-700 mb-1">公司全称 <span className="text-red-500">*</span></label>
                        <input type="text" value={getEditableParty().name} onChange={e => updateEditableParty('name', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" placeholder="如：武汉福艾利恩电气有限公司" />
                      </div>
                      <div>
                        <label className="block text-sm text-slate-700 mb-1">客户简称 <span className="text-red-500">*</span></label>
                        <input type="text" value={getEditableParty().shortName || ''} onChange={e => updateEditableParty('shortName', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" placeholder="如：福艾利恩" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm text-slate-700 mb-1">纳税人识别号 <span className="text-red-500">*</span></label>
                      <input type="text" value={getEditableParty().taxId} onChange={e => { updateEditableParty('taxId', e.target.value); }} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none font-mono text-sm" placeholder="18位统一社会信用代码" />
                    </div>
                    {/* OCR 识别摘要 */}
                    {ocrSummary && (
                      <div className="md:col-span-2 px-4 py-3 rounded-xl text-sm font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {ocrSummary}
                      </div>
                    )}
                    {/* 企业信息核验结果 */}
                    {verifySummary && (
                      <div className="md:col-span-2">
                        {verifySummary}
                      </div>
                    )}
                    <div>
                      <label className="block text-sm text-slate-700 mb-1">联系电话 <span className="text-red-500">*</span></label>
                      <input type="text" value={getEditableParty().phone} onChange={e => updateEditableParty('phone', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                    </div>
                    <div>
                      <label className="block text-sm text-slate-700 mb-1">开户银行 <span className="text-red-500">*</span></label>
                      <input type="text" value={getEditableParty().bank} onChange={e => updateEditableParty('bank', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                    </div>
                    <div>
                      <label className="block text-sm text-slate-700 mb-1">银行账号 <span className="text-red-500">*</span></label>
                      <input type="text" value={getEditableParty().account} onChange={e => updateEditableParty('account', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1">联行号 (行号)</label>
                      <input type="text" value={getEditableParty().bankCode || ''} onChange={e => updateEditableParty('bankCode', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none" placeholder="选填" />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm text-slate-700 mb-1">公司地址 <span className="text-red-500">*</span></label>
                      <input type="text" value={getEditableParty().address} onChange={e => updateEditableParty('address', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                    </div>
                    {/* 联系人信息区域 */}
                    <div className="md:col-span-2">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="text-sm font-bold text-slate-700 flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                          联系人信息
                        </h3>
                        <button
                          onClick={() => setShowContactAi(!showContactAi)}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {showContactAi ? '收起' : 'AI 识别'}
                        </button>
                      </div>
                      
                      {/* 联系人 AI 识别区域 */}
                      <AnimatePresence>
                        {showContactAi && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="mb-4 overflow-hidden"
                          >
                            <div className="p-4 bg-blue-50/50 rounded-xl border border-blue-100">
                              <textarea
                                value={contactAiText}
                                onChange={e => setContactAiText(e.target.value)}
                                placeholder={`粘贴联系人信息，例如：
王经理 13812345678
邮箱：wang@company.com
职位：采购经理`}
                                rows={4}
                                className="w-full px-3 py-2 rounded-lg border border-blue-200 bg-white focus:ring-2 focus:ring-blue-500 outline-none text-sm resize-none"
                              />
                              <div className="flex justify-end mt-2">
                                <button
                                  onClick={async () => {
                                    if (!contactAiText.trim()) return;
                                    setIsParsingContact(true);
                                    try {
                                      // 调用混元解析联系人
                                      const result = await identifyPartyA(contactAiText);
                                      if (result.signatory) {
                                        updateEditableParty('signatory', result.signatory);
                                      }
                                      if (result.signatoryPhone) {
                                        updateEditableParty('signatoryPhone', result.signatoryPhone);
                                      }
                                      if (result.email) {
                                        updateEditableParty('email', result.email);
                                      }
                                      setShowContactAi(false);
                                      setContactAiText('');
                                    } catch (err) {
                                      console.error('联系人解析失败:', err);
                                    } finally {
                                      setIsParsingContact(false);
                                    }
                                  }}
                                  disabled={isParsingContact || !contactAiText.trim()}
                                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-medium hover:bg-blue-700 disabled:opacity-50"
                                >
                                  {isParsingContact ? (
                                    <><Loader2 className="w-3.5 h-3.5 animate-spin" /> 解析中...</>
                                  ) : (
                                    <><Sparkles className="w-3.5 h-3.5" /> 解析</>
                                  )}
                                </button>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                      
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div>
                          <label className="block text-sm text-slate-700 mb-1">签约代表 <span className="text-red-500">*</span></label>
                          <input type="text" value={getEditableParty().signatory} onChange={e => updateEditableParty('signatory', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        <div>
                          <label className="block text-sm text-slate-700 mb-1">代表电话 <span className="text-red-500">*</span></label>
                          <input type="text" value={getEditableParty().signatoryPhone} onChange={e => updateEditableParty('signatoryPhone', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">电子信箱</label>
                          <input type="text" value={getEditableParty().email} onChange={e => updateEditableParty('email', e.target.value)} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none" />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-8 flex justify-end"><button onClick={() => setStep(2)} className="px-8 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all flex items-center gap-2">下一步 <ChevronRight className="w-5 h-5" /></button></div>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div key="step2" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="bg-white rounded-2xl p-8 shadow-sm border border-slate-100">
                  <h2 className="text-xl font-bold mb-6 flex items-center gap-2"><Hash className="text-blue-600" /> {data.contractType === 'sales' ? '合同基本条款' : data.contractType === 'loan' ? '借用条款设置' : '续借条款设置'}</h2>
                  {data.contractType === 'sales' && (
                    <div className="mb-6 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
                      <div className="mb-3 text-sm font-semibold text-slate-700">销售合同选型</div>
                      <div className="flex flex-wrap gap-2" role="group" aria-label="销售合同选型">
                        <button
                          type="button"
                          onClick={() => setData(prev => ({ ...prev, salesContractMode: 'standard' }))}
                          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-all ${
                            data.salesContractMode !== 'loan-conversion'
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'bg-white text-slate-600 border border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          标准销售
                        </button>
                        <button
                          type="button"
                          onClick={() => setData(prev => ({ ...prev, salesContractMode: 'loan-conversion' }))}
                          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-all ${
                            data.salesContractMode === 'loan-conversion'
                              ? 'bg-amber-500 text-white shadow-sm'
                              : 'bg-white text-slate-600 border border-slate-200 hover:border-amber-300'
                          }`}
                        >
                          借用转销售
                        </button>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-slate-500">
                        借用转销售会沿用销售合同主体，并在付款条款中写明原借用关系和设备现状。
                      </p>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <label className="block text-sm text-slate-700 mb-1">合同编号 <span className="text-red-500">*</span></label>
                      <input type="text" value={data.contractNumber} onChange={e => setData(prev => ({ ...prev, contractNumber: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none font-mono" />
                    </div>
                    <div>
                      <label className="block text-sm text-slate-700 mb-1">签订日期 <span className="text-red-500">*</span></label>
                      <input type="date" value={data.signingDate} onChange={e => setData(prev => ({ ...prev, signingDate: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                    </div>
                    
                    {data.contractType === 'sales' ? (
                      <>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">交货周期 (天) <span className="text-red-500">*</span></label>
                          <input type="number" value={data.deliveryDays} onChange={e => setData(prev => ({ ...prev, deliveryDays: parseInt(e.target.value) || 0 }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        {data.salesContractMode !== 'loan-conversion' ? (
                          <div>
                            <label className="block text-sm font-semibold text-slate-700 mb-1">提货截止日期 <span className="text-red-500">*</span></label>
                            <input type="date" value={data.completionDate} onChange={e => setData(prev => ({ ...prev, completionDate: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                          </div>
                        ) : (
                          <div>
                            <label className="block text-sm font-semibold text-slate-700 mb-1">原借用合同号 <span className="text-red-500">*</span></label>
                            <input
                              type="text"
                              value={data.loanConversionOriginalContractNumber || ''}
                              onChange={e => setData(prev => ({ ...prev, loanConversionOriginalContractNumber: e.target.value }))}
                              className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none font-mono"
                              placeholder="例如 FO26-A0368"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">付款期限 (天) <span className="text-red-500">*</span></label>
                          <input type="number" value={data.paymentDays} onChange={e => setData(prev => ({ ...prev, paymentDays: parseInt(e.target.value) || 0 }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">质保期限 (月) <span className="text-red-500">*</span></label>
                          <input type="number" value={data.warrantyMonths} onChange={e => setData(prev => ({ ...prev, warrantyMonths: parseInt(e.target.value) || 0 }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        {data.salesContractMode === 'loan-conversion' && (
                          <>
                            <div>
                              <label className="block text-sm font-semibold text-slate-700 mb-1">原借用押金情况</label>
                              <input
                                type="text"
                                value={data.loanConversionDepositDescription || ''}
                                onChange={e => setData(prev => ({ ...prev, loanConversionDepositDescription: e.target.value }))}
                                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                                placeholder="例如：免押金、已付押金5000元"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-sm font-semibold text-slate-700 mb-1">原借用设备描述</label>
                              <input
                                type="text"
                                value={data.loanConversionProductDescription || ''}
                                onChange={e => setData(prev => ({ ...prev, loanConversionProductDescription: e.target.value }))}
                                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                                placeholder="例如：1台FR3机器人（高精度版本）；留空则按产品清单自动生成"
                              />
                            </div>
                          </>
                        )}
                      </>
                    ) : data.contractType === 'loan' ? (
                      <>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">借用开始日期 <span className="text-red-500">*</span></label>
                          <input type="date" value={data.loanStartDate} onChange={e => setData(prev => ({ ...prev, loanStartDate: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">借用结束日期 <span className="text-red-500">*</span></label>
                          <input type="date" value={data.loanEndDate} onChange={e => setData(prev => ({ ...prev, loanEndDate: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="md:col-span-2 rounded-2xl border border-blue-200 bg-blue-50/70 p-5">
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <div className="flex items-center gap-2 font-bold text-blue-950">
                                <Camera className="h-5 w-5 text-blue-600" />
                                台账截图智能填充
                              </div>
                              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
                                上传包含表头和完整数据行的借用台账截图，可识别规格型号、序列号、客户、合同号、借用/归还日期、数量、部门、销售人员和备注。
                              </p>
                              <p className="mt-1 text-[11px] text-slate-500">识别时截图将发送至平台现有的腾讯云 OCR 服务，请确认图片内容允许上传。</p>
                            </div>
                            <label className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-all ${isRecognizingRenewalLedger ? 'cursor-wait bg-blue-400' : 'cursor-pointer bg-blue-600 hover:bg-blue-700'}`}>
                              {isRecognizingRenewalLedger ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                              {isRecognizingRenewalLedger ? '正在识别' : '上传台账截图'}
                              <input
                                type="file"
                                accept="image/png,image/jpeg"
                                onChange={handleRenewalLedgerUpload}
                                disabled={isRecognizingRenewalLedger}
                                className="hidden"
                              />
                            </label>
                          </div>
                          {renewalLedgerStatus && (
                            <div className={`mt-4 rounded-lg px-3 py-2 text-sm ${renewalLedgerStatus.startsWith('已填入') ? 'bg-emerald-50 text-emerald-700' : 'bg-white text-slate-600'}`}>
                              {renewalLedgerStatus}
                            </div>
                          )}
                          {renewalLedgerRows.length > 1 && (
                            <div className="mt-4 grid gap-3 lg:grid-cols-2">
                              {renewalLedgerRows.map((row, index) => (
                                <button
                                  key={`${row.contractNumber}-${row.serialNumber}-${index}`}
                                  type="button"
                                  onClick={() => applyRenewalLedgerRow(row)}
                                  className="rounded-xl border border-blue-100 bg-white p-4 text-left transition-all hover:border-blue-400 hover:shadow-sm"
                                >
                                  <div className="flex items-start justify-between gap-3">
                                    <span className="font-bold text-slate-800">{row.customerName || `第 ${index + 1} 条记录`}</span>
                                    <span className="shrink-0 text-xs font-bold text-blue-600">填入此条</span>
                                  </div>
                                  <div className="mt-2 space-y-1 text-xs text-slate-500">
                                    <div>{row.model || '未识别型号'} · {row.quantity || 1} 台</div>
                                    <div className="font-mono">{row.contractNumber || '未识别合同号'}{row.serialNumber ? ` · ${row.serialNumber}` : ''}</div>
                                    <div>{row.loanDate || row.transferDate || '未识别借用日期'} → {row.returnDate || '未识别归还日期'}</div>
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">原借用合同号 <span className="text-red-500">*</span></label>
                          <input type="text" value={data.originalContractNumber || ''} onChange={e => setData(prev => ({ ...prev, originalContractNumber: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none font-mono" placeholder="例如 FO26-A0828" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">原借出日期 <span className="text-red-500">*</span></label>
                          <input type="date" value={data.originalLoanStartDate || ''} onChange={e => setData(prev => ({ ...prev, originalLoanStartDate: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">原到期日期 <span className="text-red-500">*</span></label>
                          <input type="date" value={data.originalLoanEndDate || ''} onChange={e => setData(prev => ({ ...prev, originalLoanEndDate: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">续借后到期日期 <span className="text-red-500">*</span></label>
                          <input type="date" value={data.renewalEndDate || ''} onChange={e => setData(prev => ({ ...prev, renewalEndDate: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">部门</label>
                          <input type="text" value={data.renewalDepartment || ''} onChange={e => setData(prev => ({ ...prev, renewalDepartment: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none" placeholder="可由台账截图识别" />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold text-slate-700 mb-1">销售人员</label>
                          <input type="text" value={data.renewalSalesperson || ''} onChange={e => setData(prev => ({ ...prev, renewalSalesperson: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none" placeholder="可由台账截图识别" />
                        </div>
                        <div className="md:col-span-2">
                          <label className="block text-sm font-semibold text-slate-700 mb-1">台账备注</label>
                          <input type="text" value={data.renewalLedgerRemarks || ''} onChange={e => setData(prev => ({ ...prev, renewalLedgerRemarks: e.target.value }))} className="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none" placeholder="可由台账截图识别，仍可手工修改" />
                        </div>
                      </>
                    )}
                    
                    {(data.contractType === 'loan' || (data.contractType === 'sales' && data.salesContractMode !== 'loan-conversion')) && <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-100">
                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1">{data.contractType === 'sales' ? '交货地点' : '借用设备提取地点'} <span className="text-red-500">*</span></label>
                        <div className="flex gap-6 mt-2">
                          {['甲方', '乙方'].map((loc) => (
                            <label key={loc} className="flex items-center gap-2 cursor-pointer group">
                              <input 
                                type="radio" 
                                name="deliveryLocation" 
                                value={loc} 
                                checked={data.deliveryLocation === loc}
                                onChange={() => setData(prev => ({ ...prev, deliveryLocation: loc as '甲方' | '乙方' }))}
                                className="w-4 h-4 text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                              />
                              <span className="text-sm font-medium text-slate-700 group-hover:text-blue-600 transition-colors">{loc}所在地</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm text-slate-700 mb-1">具体交货地址 <span className="text-red-500">*</span></label>
                        <input 
                          type="text" 
                          value={data.deliveryAddress} 
                          onChange={e => setData(prev => ({ ...prev, deliveryAddress: e.target.value }))} 
                          className="w-full px-4 py-2.5 rounded-xl border border-red-200 focus:ring-2 focus:ring-red-500 outline-none" 
                          placeholder="请输入详细交货地址"
                        />
                      </div>
                    </div>}
                  </div>
                  <div className="mt-8 flex justify-between">
                    <button onClick={() => setStep(1)} className="px-8 py-3 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50 transition-all">上一步</button>
                    <button onClick={() => setStep(3)} className="px-8 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all flex items-center gap-2">下一步 <ChevronRight className="w-5 h-5" /></button>
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div key="step3" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="bg-white rounded-2xl p-8 shadow-sm border border-slate-100">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-bold flex items-center gap-2"><Package className="text-blue-600" /> {data.contractType === 'sales' ? data.salesContractMode === 'loan-conversion' ? '借用转销售产品清单' : '产品采购清单' : data.contractType === 'loan' ? '借用产品清单' : '续借设备清单'}</h2>
                    <button onClick={addProduct} disabled={data.contractType === 'renewal' && data.products.length >= 4} className="text-sm font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 bg-blue-50 px-3 py-1.5 rounded-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed"><Plus className="w-4 h-4" /> 添加产品{data.contractType === 'renewal' ? `（${data.products.length}/4）` : ''}</button>
                  </div>
                  <div className="space-y-4">
                    {data.products.map((product, index) => (
                      <div key={index} className="p-5 rounded-2xl bg-slate-50 border border-slate-100 relative group">
                        {data.products.length > 1 && <button onClick={() => removeProduct(index)} className="absolute -top-2 -right-2 p-1.5 bg-white border border-slate-200 text-red-500 rounded-full shadow-sm opacity-0 group-hover:opacity-100 transition-all"><Trash2 className="w-4 h-4" /></button>}
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                          <div className="md:col-span-2">
                            <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">产品型号 / 名称</label>
                            <div className="flex gap-2">
                              <select 
                                className="w-1/3 px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white text-sm"
                                onChange={(e) => {
                                  // 只使用后端正式目录，避免已删除的默认产品重新出现。
                                  const firestoreProduct = catalogProducts.find(p => p.id === e.target.value);
                                  if (firestoreProduct) {
                                    setData(prev => {
                                      const newProducts = [...prev.products];
                                      newProducts[index] = { 
                                        ...newProducts[index], 
                                        name: firestoreProduct.name, 
                                        unitPriceIncTax: firestoreProduct.unitPrice,
                                        unit: firestoreProduct.unit || '套',
                                        basePrice: firestoreProduct.unitPrice,
                                        hasPrecisionVersion: firestoreProduct.hasPrecisionVersion ?? false,
                                        isPrecisionVersion: false,
                                        remarks: '标准机，不含示教器',
                                      };
                                      return { ...prev, products: newProducts };
                                    });
                                    return;
                                  }

                                }}
                                value={
                                  catalogProducts.find(p => p.name === product.name)?.id 
                                  ?? ""
                                }
                              >
                                <option value="">快速选择型号...</option>
                                {catalogProducts.map(p => (
                                  <option key={p.id} value={p.id}>{p.name}{p.model ? ` (${p.model})` : ''}</option>
                                ))}
                              </select>
                              <input 
                                type="text" 
                                value={product.name} 
                                onChange={e => handleProductChange(index, 'name', e.target.value)} 
                                className="flex-1 px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" 
                                placeholder="或手动输入名称..." 
                              />
                            </div>
                            {/* 高精度版切换 */}
                            {product.hasPrecisionVersion && (
                              <div className="mt-2 flex items-center gap-2">
                                <span className="text-xs text-slate-500">版本：</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setData(prev => {
                                      const newProducts = [...prev.products];
                                      const p = newProducts[index];
                                      const base = p.basePrice ?? p.unitPriceIncTax;
                                      const toPrecision = !p.isPrecisionVersion;
                                      newProducts[index] = {
                                        ...p,
                                        basePrice: base,
                                        isPrecisionVersion: toPrecision,
                                        unitPriceIncTax: toPrecision ? base + PRECISION_PRICE_DELTA : base,
                                        remarks: toPrecision ? '高精度版，不含示教器' : '标准机，不含示教器',
                                      };
                                      return { ...prev, products: newProducts };
                                    });
                                  }}
                                  className={`flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border transition-all ${
                                    product.isPrecisionVersion
                                      ? 'bg-amber-500 text-white border-amber-500 hover:bg-amber-600'
                                      : 'bg-white text-slate-500 border-slate-300 hover:border-amber-400 hover:text-amber-600'
                                  }`}
                                >
                                  {product.isPrecisionVersion ? '⚡ 高精度版 (+¥2000)' : '标准版'}
                                </button>
                              </div>
                            )}
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">单位</label>
                            <input type="text" value={product.unit} onChange={e => handleProductChange(index, 'unit', e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">数量</label>
                            <input type="number" value={product.quantity} onChange={e => handleProductChange(index, 'quantity', parseInt(e.target.value) || 0)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" />
                          </div>
                          {data.contractType === 'sales' ? (
                            <>
                              <div>
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">含税单价 (元)</label>
                                <input type="number" value={product.unitPriceIncTax} onChange={e => handleProductChange(index, 'unitPriceIncTax', parseFloat(e.target.value) || 0)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">税率</label>
                                <select value={product.taxRate} onChange={e => handleProductChange(index, 'taxRate', parseFloat(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white">
                                  <option value={0.13}>13% (标准)</option>
                                  <option value={0.09}>9%</option>
                                  <option value={0.06}>6%</option>
                                  <option value={0}>0%</option>
                                </select>
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">备注</label>
                                <input type="text" value={product.remarks} onChange={e => handleProductChange(index, 'remarks', e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" />
                              </div>
                            </>
                          ) : data.contractType === 'loan' ? (
                            <>
                              <div>
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">设备售价 (元)</label>
                                <input type="number" value={product.unitPriceIncTax} onChange={e => handleProductChange(index, 'unitPriceIncTax', parseFloat(e.target.value) || 0)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">用途</label>
                                <input type="text" value={product.purpose || ''} onChange={e => handleProductChange(index, 'purpose', e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" placeholder="请输入产品用途" />
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">备注</label>
                                <input type="text" value={product.remarks} onChange={e => handleProductChange(index, 'remarks', e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" />
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">整机序列号</label>
                                <input type="text" value={product.equipmentSerialNumber || ''} onChange={e => handleProductChange(index, 'equipmentSerialNumber', e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white font-mono" placeholder="请输入整机序列号" />
                              </div>
                              <div className="md:col-span-2">
                                <label className="block text-xs font-bold text-slate-400 mb-1 uppercase">SN 码</label>
                                <input type="text" value={product.snCode || ''} onChange={e => handleProductChange(index, 'snCode', e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white font-mono" placeholder="请输入 SN 码" />
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {data.contractType === 'renewal' && (
                    <div className="mt-6 space-y-6 rounded-2xl border border-blue-100 bg-blue-50/40 p-5">
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-2">设备使用状态 <span className="text-red-500">*</span></label>
                        <div className="flex flex-wrap gap-3">
                          {(['使用中', '闲置', '已售出', '未拆封'] as const).map(status => (
                            <label key={status} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                              <input type="radio" name="renewalUsageStatus" checked={data.renewalUsageStatus === status} onChange={() => setData(prev => ({ ...prev, renewalUsageStatus: status }))} />
                              {status}
                            </label>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-2">应用行业 <span className="text-red-500">*</span></label>
                        <div className="flex flex-wrap gap-3">
                          {(['一般工业', '传统工业', '教育', '新零售', '医疗', '其他'] as const).map(industry => (
                            <label key={industry} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
                              <input type="radio" name="renewalIndustry" checked={data.renewalIndustry === industry} onChange={() => setData(prev => ({ ...prev, renewalIndustry: industry }))} />
                              {industry}
                            </label>
                          ))}
                        </div>
                        {data.renewalIndustry === '其他' && (
                          <input type="text" value={data.renewalIndustryOther || ''} onChange={e => setData(prev => ({ ...prev, renewalIndustryOther: e.target.value }))} className="mt-3 w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" placeholder="请输入其他行业" />
                        )}
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-2">应用场景描述 <span className="text-red-500">*</span></label>
                        <textarea value={data.renewalApplicationScene || ''} onChange={e => setData(prev => ({ ...prev, renewalApplicationScene: e.target.value }))} className="min-h-24 w-full px-3 py-2 rounded-lg border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none bg-white" placeholder="例如：焊接项目、上下料测试、教学演示等" />
                      </div>
                      <div>
                        <label className="block text-sm font-bold text-slate-700 mb-2">使用图片或视频截图（最多 3 张）</label>
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-bold text-blue-600 border border-blue-200 hover:bg-blue-50">
                          <Upload className="w-4 h-4" /> 上传图片
                          <input type="file" accept="image/png,image/jpeg" multiple onChange={handleRenewalImagesUpload} className="hidden" disabled={renewalImages.length >= 3} />
                        </label>
                        {renewalImages.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {renewalImages.map((image, index) => (
                              <span key={`${image.name}-${index}`} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600">
                                {image.name}
                                <button type="button" onClick={() => setRenewalImages(prev => prev.filter((_, imageIndex) => imageIndex !== index))} className="text-red-500" aria-label={`删除图片 ${image.name}`}><X className="w-3 h-3" /></button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="mt-8 flex justify-between">
                    <button onClick={() => setStep(2)} className="px-8 py-3 border border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-50 transition-all">上一步</button>
                    <button onClick={handleGenerate} disabled={isGenerating} className="px-10 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all flex items-center gap-2 shadow-lg shadow-blue-100 disabled:opacity-50">
                      {isGenerating ? '正在生成...' : data.contractType === 'renewal' ? '生成并下载两个文件' : '生成并下载合同'} <Download className="w-5 h-5" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="space-y-6">
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-100">
              <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-slate-800"><CheckCircle2 className="w-5 h-5 text-blue-600" /> {data.contractType === 'sales' ? '费用预览' : data.contractType === 'loan' ? '借用信息' : '续借信息'}</h3>
              <div className="space-y-4">
                {data.contractType === 'sales' ? (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">含税总金额</span>
                      <span className="text-xl text-blue-600">¥ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    </div>
                    {data.salesContractMode === 'loan-conversion' && (
                      <div className="flex justify-between gap-3">
                        <span className="text-slate-500">原借用合同号</span>
                        <span className="font-mono text-amber-600">{data.loanConversionOriginalContractNumber || '未填写'}</span>
                      </div>
                    )}
                  </div>
                ) : data.contractType === 'loan' ? (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between"><span className="text-slate-500">设备金额（单价）</span><span className="text-blue-600">¥ {(data.products[0]?.unitPriceIncTax || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
                    <div className="flex justify-between"><span className="text-slate-500">设备押金（总价）</span><span className="text-blue-600">¥ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span></div>
                  </div>
                ) : (
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between gap-3"><span className="text-slate-500">原合同号</span><span className="text-blue-600 font-mono">{data.originalContractNumber || '未填写'}</span></div>
                    <div className="flex justify-between gap-3"><span className="text-slate-500">原到期日</span><span className="text-slate-700">{data.originalLoanEndDate || '未填写'}</span></div>
                    <div className="flex justify-between gap-3"><span className="text-slate-500">新到期日</span><span className="text-blue-600">{data.renewalEndDate || '未填写'}</span></div>
                    <div className="pt-2 text-xs text-slate-500">将生成续借合同（Word）和借用调研表（Excel）</div>
                  </div>
                )}
                <div className="p-4 bg-slate-50 rounded-xl space-y-2 text-xs">
                  <div className="flex justify-between"><span className="text-slate-400">客户</span><span className="text-slate-600 truncate ml-4">{getEditableParty().name || '未填写'}</span></div>
                  <div className="flex justify-between"><span className="text-slate-400">编号</span><span className="text-slate-600 font-mono">{data.contractNumber}</span></div>
                </div>
              </div>
            </div>
            <div className="bg-blue-600 rounded-2xl p-6 text-white shadow-lg shadow-blue-100">
              <h4 className="font-bold mb-3 flex items-center gap-2"><FileText className="w-5 h-5" /> 模板说明</h4>
              <p className="text-sm text-blue-100 leading-relaxed">
                {data.contractType === 'sales'
                  ? data.salesContractMode === 'loan-conversion'
                    ? '当前使用《法奥产品采购合同》的“借用转销售”选型，将自动写入原借用关系、设备现状接受和转销售终止条款。客户作为甲方，法奥作为乙方。'
                    : '当前正在使用《法奥产品采购合同》标准模板。客户作为甲方，法奥作为乙方。'
                  : data.contractType === 'loan'
                    ? '当前正在使用《法奥产品借用合同》标准模板。法奥作为甲方，客户作为乙方。'
                    : '当前将同时生成《借续补充协议》和《产品借用情况调研报告》。法奥作为甲方，客户作为乙方。'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>

      {/* Template Settings Sidebar */}
      <AnimatePresence>
        {showTemplateSettings && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowTemplateSettings(false)}
              className="fixed inset-0 bg-slate-900/20 backdrop-blur-sm z-40"
            />
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              className="fixed top-0 right-0 h-full w-full max-w-md bg-white shadow-2xl z-50 overflow-y-auto"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <Settings2 className="w-5 h-5 text-blue-600" />
                  模板与乙方信息设置
                </h2>
                <button onClick={() => setShowTemplateSettings(false)} className="p-2 hover:bg-slate-100 rounded-lg transition-all">
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              
              <div className="p-6 space-y-8">
                <section>
                  <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">页眉 Logo 设置</h3>
                  <div className="space-y-4">
                    <div className="flex items-center gap-4">
                      <div className="w-24 h-12 bg-slate-50 rounded-lg border border-slate-200 flex items-center justify-center overflow-hidden">
                        <img 
                          src={data.customLogo || LOGO_BASE64} 
                          alt="Current Logo" 
                          className="max-w-full max-h-full object-contain" 
                          referrerPolicy="no-referrer"
                        />
                      </div>
                      <div className="flex-1">
                        <label className="relative cursor-pointer bg-white border border-slate-200 px-4 py-2 rounded-xl text-xs font-bold hover:bg-slate-50 transition-all inline-block">
                          <span>上传新 Logo</span>
                          <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                        </label>
                        {data.customLogo && (
                          <button 
                            onClick={() => setData(prev => ({ ...prev, customLogo: undefined }))}
                            className="ml-2 text-xs text-red-500 hover:text-red-600 font-bold"
                          >
                            恢复默认
                          </button>
                        )}
                        <p className="text-[10px] text-slate-400 mt-1">建议尺寸: 4.44cm x 0.4cm (约 168x15px), PNG 格式</p>
                      </div>
                    </div>
                  </div>
                </section>

                <section>
                  <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">乙方（卖方）默认信息</h3>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">公司全称</label>
                      <input type="text" value={data.partyB.name} onChange={e => updatePartyB('name', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">纳税人识别号</label>
                      <input type="text" value={data.partyB.taxId} onChange={e => updatePartyB('taxId', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">开户银行</label>
                      <input type="text" value={data.partyB.bank} onChange={e => updatePartyB('bank', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">银行账号</label>
                      <input type="text" value={data.partyB.account} onChange={e => updatePartyB('account', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">联行号 (行号)</label>
                      <input type="text" value={data.partyB.bankCode || ''} onChange={e => updatePartyB('bankCode', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">公司地址</label>
                      <input type="text" value={data.partyB.address} onChange={e => updatePartyB('address', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-slate-500 mb-1">签约代表</label>
                        <input type="text" value={data.partyB.signatory} onChange={e => updatePartyB('signatory', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-500 mb-1">代表电话</label>
                        <input type="text" value={data.partyB.signatoryPhone} onChange={e => updatePartyB('signatoryPhone', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">电子信箱</label>
                      <input type="text" value={data.partyB.email || ''} onChange={e => updatePartyB('email', e.target.value)} className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none text-sm" />
                    </div>
                  </div>
                </section>

                <section className="pt-6 border-t border-slate-100">
                  <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">模板全局设置</h3>
                  <div className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                    <p className="text-xs text-slate-500 leading-relaxed">
                      当前模板为《法奥产品采购合同》标准版。
                      <br /><br />
                      修改乙方信息将即时生效于生成的合同文档底部签署栏及页眉。
                    </p>
                  </div>
                </section>
              </div>

              <div className="p-6 border-t border-slate-100 sticky bottom-0 bg-white">
                <button 
                  onClick={() => setShowTemplateSettings(false)}
                  className="w-full py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all shadow-lg shadow-blue-100"
                >
                  保存并关闭
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Product Manager Modal */}
      <AnimatePresence>
        {showProductManager && isAdmin && (
          <AdminPanel onClose={() => setShowProductManager(false)} />
        )}
      </AnimatePresence>

      {/* User Manager Sidebar */}
      <AnimatePresence>
        {showUserManager && isAdmin && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowUserManager(false)}
              className="fixed inset-0 bg-slate-900/20 backdrop-blur-sm z-40"
            />
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              className="fixed top-0 right-0 h-full w-full max-w-lg bg-white shadow-2xl z-50 overflow-y-auto"
            >
              <UserManagerContent onClose={() => setShowUserManager(false)} />
            </motion.div>
          </>
        )}
      </AnimatePresence>
      
      {/* Hidden Login Component */}
      <HiddenLogin 
        onLogin={handleLogin}
        onLogout={handleLogout}
      />
    </div>
  );
}
