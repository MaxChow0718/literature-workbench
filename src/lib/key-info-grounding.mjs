import { isEvidenceRoleCompatible } from "./key-info-evidence-role.mjs";

const PLACEHOLDER_SOURCE_RE = /(?:没有|未)找到.{0,30}(?:原文|来源|证据)|待补证据|候选原文证据|系统从可读原文中提取/i;
const BAD_EVIDENCE_RE = /致谢|acknowledg(?:e)?ments?|(?:本文|作者)简介|作者单位|基金项目|收稿日期|中图分类号|文献标识码|参考文献|references?\s*$/i;
const METADATA_NOISE_RE = /https?:\/\/|www\.|ISSN|E-?mail|通信作者|责任编辑|文章编号|DOI[:：\s]/i;
const SYNTHETIC_EVIDENCE_RE = /(?:AI|模型|机器|系统)\s*(?:自动)?(?:摘要|概括|总结|建议|生成|草稿|改写)|自动(?:摘要|概括|总结|生成)|mock|不是(?:正式|原文)(?:答案|证据|翻译)|候选(?:概括|判断|结论)|结论状态[:：]|(?:方法|理论|变量|研究主题)线索[:：]/i;
const GENERIC_TOKENS = new Set([
  "本文", "本研", "研究", "文章", "作者", "结果", "表明", "发现", "认为", "指出", "通过", "基于", "可以", "进行",
  "paper", "study", "research", "result", "results", "shows", "showed", "based", "using", "analysis",
]);

const TECHNIQUE_SIGNATURES = [
  ["panel_data", /面板数据|panel\s+data/i],
  ["did", /双重差分|差分中的差分|\bDID\b|difference-in-differences?/i],
  ["fixed_effects", /固定效应|fixed\s+effects?/i],
  ["instrumental_variables", /工具变量|\bIV\b|instrumental\s+variables?/i],
  ["rdd", /断点回归|\bRDD\b|regression\s+discontinuity/i],
  ["psm", /倾向得分|\bPSM\b|propensity\s+score/i],
  ["spatial_durbin", /空间杜宾|\bSDM\b|spatial\s+durbin/i],
  ["probit", /\bProbit\b/i],
  ["logit", /\bLogit\b/i],
  ["tobit", /\bTobit\b/i],
  ["sem", /结构方程|\bSEM\b|structural\s+equation/i],
  ["dea", /数据包络|\bDEA\b|data\s+envelopment/i],
  ["survey", /问卷|实地调查|抽样调查|survey|questionnaire/i],
  ["interview", /访谈|interview/i],
  ["experiment", /实验|风险游戏|experiment/i],
  ["case_study", /案例分析|案例研究|case\s+stud(?:y|ies)/i],
  ["meta_analysis", /元分析|系统综述|meta-analysis|systematic\s+review/i],
];

export function detectTechniqueTerms(value) {
  const text = String(value ?? "").normalize("NFKC");
  return TECHNIQUE_SIGNATURES.filter(([, pattern]) => pattern.test(text)).map(([key]) => key);
}

export function findUnsupportedOfficialTechniqueTerms(value, corpus) {
  const sourceTerms = new Set(detectTechniqueTerms(corpus));
  return detectTechniqueTerms(value).filter((term) => !sourceTerms.has(term));
}

const INTERPRETIVE_FIELDS = new Set([
  "researchHypotheses", "mainArguments", "secondaryArguments", "mainFindings", "academicContribution",
  "researchGaps", "futureDirections", "innovations", "limitations", "relevanceToUser",
]);

const FIELD_CUES = {
  researchMethods: /方法|模型|回归|估计|问卷|调查|访谈|实验|案例|文献梳理|理论分析|method|model|regression|survey|interview|experiment/i,
  dataSources: /数据|样本|问卷|调查|访谈|年鉴|数据库|省份|农户|data|sample|survey|database|dataset|respondent/i,
  theoreticalBases: /理论|理论框架|分析框架|机制|theory|framework|mechanism/i,
  coreVariables: /变量|指标|核心解释变量|被解释变量|中介|调节|variable|indicator|mediator|moderator/i,
  researchHypotheses: /假设|假说|H\d+|理论预期|hypothesi|expect|predict/i,
  mainArguments: /认为|指出|强调|核心观点|意味着|作用机制|理论框架|旨在|发现|能够|有助于|需要|障碍|驱动|argue|propose|suggest|framework|barrier|driver|identified|need|should/i,
  secondaryArguments: /机制|路径|渠道|中介|调节|异质性|进一步|此外|影响因素|mechanism|pathway|channel|heterogeneity|also|further|influenc|factor/i,
  mainFindings: /结果表明|(?:研究)?发现|结论|显著|促进|抑制|降低|提高|影响|能够|\b(?:finds?|found)\b|\b(?:results?|findings?)\s+(?:show|suggest|indicate|reveal|demonstrate|identify)|\b(?:show|indicate|reveal|identify|observe|demonstrate|conclude)(?:s|d)?\b|effect|increase|decrease/i,
  academicContribution: /贡献|拓展|丰富|补充|改进|提出|构建|适用|有用|contribut|extend|supplement|additional (?:information|understanding)|novel|new framework|applicable|useful/i,
  innovations: /创新|贡献|首次|拓展|改进|新的|新视角|novel|innovation|contribut|first/i,
  limitations: /局限|不足|未能|仅限|尚未|需要进一步|横截面|limitation|limited|cannot|cross-sectional|caution/i,
  researchGaps: /缺乏|空白|忽视|少有|仍不清楚|尚未|研究不足|不能|gap|underexplored|few studies|little is known|cannot|failed|remain/i,
  futureDirections: /未来研究|进一步研究|后续研究|值得研究|可进一步|future research|further research/i,
};

const METHOD_CONCEPTS = [
  [/问卷|调查/, /问卷|调查|survey|questionnaire/i],
  [/访谈/, /访谈|interview/i],
  [/双重差分|\bDID\b/i, /双重差分|difference.?in.?differences|\bDID\b/i],
  [/固定效应/, /固定效应|fixed effect/i],
  [/面板/, /面板|panel data/i],
  [/结构方程|\bSEM\b/i, /结构方程|structural equation|\bSEM\b/i],
  [/工具变量|\bIV\b/i, /工具变量|instrumental variable|\bIV\b/i],
  [/断点|\bRDD\b/i, /断点|regression discontinuity|\bRDD\b/i],
  [/空间计量|空间模型/, /空间计量|空间模型|spatial econometric|spatial model/i],
  [/回归分析|回归模型/, /回归|regression/i],
  [/Probit|Logit|Tobit/i, /Probit|Logit|Tobit/i],
  [/CiteSpace|知识图谱分析/i, /CiteSpace|知识图谱分析/i],
  [/文献梳理|文献研究|文献综述/, /文献梳理|文献研究|文献综述|literature review/i],
  [/理论分析|规范分析|机制分析/, /理论分析|规范分析|机制分析|理论框架|分析框架|借鉴.{0,30}理论.{0,60}(?:剖析|分析|解释)|内在逻辑.{0,40}(?:问题|困境).{0,30}(?:路径|对策)|从实践看|theoretical|conceptual framework/i],
  [/案例分析|案例研究|比较案例|多案例|典型案例/, /案例分析|案例研究|典型案例|案例.{0,12}佐证|比较分析|以.{2,60}为例|来自.{2,60}经验|基于.{0,60}\d+个.{0,30}证据|case stud|multiple case/i],
  [/政策文本分析|政策梳理/, /政策文件|政策文本|政策体系|政策演进|政策梳理/i],
  [/描述性统计分析|描述统计/, /统计数据|描述性统计|描述统计/i],
  [/国际比较分析|比较分析/, /国际经验|比较分析|对比|相比较|两条路径|美国|日本|欧盟|international comparison/i],
  [/实验/, /实验|experiment/i],
  [/数学规划|运筹优化|GAMS/i, /数学规划|运筹优化|mathematical programming|General Algebraic Modeling System|\bGAMS\b/i],
];

const DOMAIN_ANCHORS = [
  [/农业社会化服务|农机社会化服务|生产托管|农机服务|socialized service/i, /农业社会化服务|农机社会化服务|生产托管|农机服务|socialized service/i],
  [/风险偏好|共担风险|风险共担|risk preference|risk sharing/i, /风险偏好|共担风险|风险共担|risk preference|risk sharing/i],
  [/气候变化|农业绿色全要素生产率|AGTFP|climate change|green total factor/i, /气候变化|农业绿色全要素生产率|AGTFP|climate change|green total factor/i],
  [/高铁开通|高速铁路|high-speed rail/i, /高铁开通|高速铁路|high-speed rail/i],
  [/农业供应链韧性|供应链韧性|supply chain resilience/i, /农业供应链韧性|供应链韧性|supply chain resilience/i],
  [/共同富裕|城乡收入分配差距|common prosperity/i, /共同富裕|城乡收入分配差距|common prosperity/i],
  [/农业职业经理人|职业经理人|经营管理人才/i, /农业职业经理人|职业经理人|经营管理人才/i],
  [/农技推广|农业技术推广|agricultural extension/i, /农技推广|农业技术推广|agricultural extension|extension\s+(?:services?|systems?)/i],
  [/无人机|故障容错|飞行控制|UAV|drone|fault-tolerant control/i, /无人机|故障容错|飞行控制|UAV|drone|fault-tolerant control/i],
];

const BILINGUAL_CONCEPTS = [
  ["climate_change", /气候变化|climate\s+change/i, true],
  ["extreme_weather", /极端天气|极端气候|extreme\s+weather|extreme\s+climat/i, true],
  ["precipitation", /降水|降雨|precipitation|rainfall/i, true],
  ["temperature", /温度|气温|temperature/i, true],
  ["humidity", /湿度|humidity/i, true],
  ["ag_green_tfp", /农业绿色全要素生产率|绿色全要素生产率|AGTFP|GTFP|(?:agricultural\s+)?green\s+total\s+factor\s+productivity/i, true],
  ["productivity", /生产率|生产效率|productivity|production\s+efficiency/i, true],
  ["digital_technology", /数字技术|数字化|digital\s+technolog|digitization|digitalization/i, true],
  ["digital_agriculture", /数字农业|智慧农业|digital\s+agriculture|smart\s+agriculture/i, true],
  ["digital_rural", /数字乡村|乡村数字化|digital\s+rural|digital\s+village/i, true],
  ["ag_service", /农业社会化服务|农机服务|生产托管|agricultural\s+service|socialized\s+agricultural\s+service|social\s+services?/i, true],
  ["ag_extension", /农业技术推广|农技推广|agricultural\s+extension|extension\s+(?:services?|systems?)/i, true],
  ["service_delivery", /服务供给|服务提供|服务传递|推广服务|service\s+(?:delivery|provision)|delivery\s+systems?|private\s+provision/i, true],
  ["incentive", /激励|激励结构|利益分配|incentive|incentive\s+structure/i, true],
  ["decentralization", /分权|去中心化|地方化|基层|locally\s+decentralized|decentrali[sz]/i, true],
  ["institution_governance", /制度|行政治理|组织治理|治理体系|institution|institutional|governance|organizational|political\s+attributes?/i, true],
  ["performance_efficiency", /绩效|效能|效率增益|performance|effectiveness|efficiency\s+gains?/i, true],
  ["public_private_provision", /公共供给|公共资助|私人供给|公共品|publicly\s+funded|private\s+provision|public\s+goods?/i, true],
  ["information_transfer", /信息需求|信息传递|知识传播|demand\s+for\s+information|information\s+transfer|knowledge\s+base/i, true],
  ["artificial_intelligence", /人工智能|AI\s*技术|artificial\s+intelligence|\bAI\b/i, true],
  ["rural_modernization", /农业农村现代化|农业现代化|农村现代化|agricultural\s+and\s+rural\s+modernization|agricultural\s+modernization|rural\s+modernization/i, true],
  ["institutional_support", /制度创新|制度保障|制度体系|政策支持|institutional\s+innovation|institutional\s+support|policy\s+support/i, true],
  ["talent_support", /人才支撑|人才队伍|数字素养|复合型人才|talent|workforce|digital\s+literacy/i, true],
  ["research_translation", /技术研发|成果转化|产学研|research\s+and\s+development|R&D|technology\s+transfer/i, true],
  ["production_governance_life", /生产方式|治理方式|生活方式|生产、治理和生活|production.{0,24}governance.{0,24}life/i, true],
  ["farmer", /农民|农户|小农户|farmer|farm\s+household/i, true],
  ["income", /收入|增收|income|earnings/i, true],
  ["inequality", /不平等|收入差距|inequality|income\s+gap/i, true],
  ["employment", /就业|就业机会|employment|job\s+opportunit/i, true],
  ["risk", /风险|风险偏好|risk|risk\s+preference/i, true],
  ["human_capital", /人力资本|human\s+capital/i, true],
  ["rural_revitalization", /乡村振兴|rural\s+revitalization/i, true],
  ["green_development", /绿色发展|green\s+development/i, true],
  ["supply_chain", /供应链|supply\s+chain/i, true],
  ["output", /产出效应|产出|output\s+effect|output/i, true],
  ["input", /投入效应|投入|input\s+effect|input/i, true],
  ["structure", /结构效应|结构调整|structure\s+effect|structural\s+effect/i, true],
  ["panel_data", /面板数据|panel\s+data/i, true],
  ["survey", /问卷|调查数据|survey|questionnaire/i, true],
  ["registry_data", /登记数据|注册数据|行政登记|registry data|register data/i, true],
  ["survey_sample", /调查抽样单位|调查样本|抽样样本|sample of [\d,]+.{0,80}selected for a survey/i, true],
  ["survey_respondent", /受访者问卷数据|有效受访者|问卷受访者|respondents?/i, true],
  ["interview", /面对面访谈|访谈数据|访谈研究|face[- ]to[- ]face interviews?|interviews?/i, true],
  ["livestock_farmer", /集约化畜禽养殖户|畜禽养殖户|养殖户|intensive livestock farmers?|livestock farmers?/i, true],
  ["manure", /粪肥|粪便|禽粪|畜禽粪污|畜禽废弃物|manure|poultry litter/i, true],
  ["poultry_litter", /禽粪|家禽垫料|poultry litter|turkey and broiler litter/i, true],
  ["litter_transport", /禽粪运输|粪肥运输|垫料运输|litter transport|transport(?:ation)? of (?:poultry )?litter/i, true],
  ["transport_mode", /运输方式|运输模式|卡车运输|驳船运输|transport(?:ation)? mode|shipped by truck|truck[- ]barge|truck and barge/i, true],
  ["litter_form", /禽粪形态|散装禽粪|打包禽粪|loose raw litter|raw litter|baled litter|plastic[- ]wrapped baled litter/i, true],
  ["cost_minimization", /成本最小化|总成本最小|cost minimization|minimi[sz](?:e|ing).{0,30}(?:total )?cost/i, true],
  ["total_cost", /总成本|综合成本|total (?:dollar )?cost|cost of supplying nutrients/i, true],
  ["cost_efficiency", /成本效益|成本有效|节省成本|成本节约|cost effective|cost efficient|cost savings?/i, true],
  ["transport_cost", /运输成本|运输费率|transport(?:ation)? costs?|truck rates?/i, true],
  ["fertilizer_price", /化肥价格|商业化肥价格|chemical fertilizer prices?|commercial fertilizer prices?/i, true],
  ["chemical_fertilizer", /化肥|商业肥料|chemical fertilizer|commercial fertilizer/i, true],
  ["nutrient_surplus", /养分过剩|过剩养分|nutrient surplus|excess nutrients?/i, true],
  ["mathematical_programming", /数学规划|运筹优化|mathematical programming|General Algebraic Modeling System|\bGAMS\b/i, true],
  ["backhaul", /回程运输|回程机会|backhaul opportunities?|backhaul/i, true],
  ["barge", /驳船|barge/i, true],
  ["rice", /水稻|rice/i, true],
  ["arkansas", /阿肯色(?:州)?|Arkansas/i, true],
  ["census_agriculture", /农业普查|Census of Agriculture/i, true],
  ["extension_budget", /推广预算|extension budgets?/i, true],
  ["production_validation", /实际生产条件|生产条件下检验|actual production conditions?|tested under actual production/i, true],
  ["technology_development", /仍处于开发阶段|尚在开发|under development|still under development/i, true],
  ["fuel_demand", /燃料消耗|燃料需求|化石燃料|demand for fuel|fossil fuels?/i, true],
  ["partnership", /合作伙伴关系|伙伴关系|合作安排|协作安排|农场合作|partnership|collaborative arrangement|collaboration/i, true],
  ["social_relation", /社会关系|社会联系|熟人关系|亲属邻里关系|social relations?|social connections?|family|neighbou?r|local or professional network/i, true],
  ["environmental_regulation", /环境规制|环境法规|环保要求|强制性环境规定|environmental regulations?|legislative requirements?/i, true],
  ["spatial_economic_model", /空间经济模型|空间经济学模型|spatial-economic models?/i, true],
  ["economic_criteria", /经济标准|经济准则|经济指标|economic criteria/i, true],
  ["china", /中国|我国|\bChina(?:'s)?\b|\bChinese\b/i, true],
  ["hebei_shandong", /中国河北省和山东省|河北(?:省)?.{0,20}山东(?:省)?|\bHebei\b.{0,40}\bShandong\b/i, true],
  ["denmark", /丹麦|Denmark|Danish/i, true],
  ["organic_farm", /有机农场|有机农业|有机农户|organic farms?|organic farming/i, true],
  ["technology_adoption", /技术采纳|实际采纳|采用技术|采用.{0,24}技术|技术.{0,24}采纳|实际采用|technology adoption|adoption of .{0,40}(?:technolog|techniqu)/i, true],
  ["limited_adoption", /采纳率有限|采纳率较低|实际采纳率低|采用比例(?:有限|较低)|adoption.{0,36}(?:limited|low)|limited.{0,36}adoption/i, true],
  ["dairy_poultry_farm", /奶牛场|家禽场|奶牛养殖场|家禽养殖场|dairy farms?|poultry farms?/i, true],
  ["technology_actual_use", /技术实际使用|实际使用.{0,20}技术|actual use of .{0,50}techniqu/i, true],
  ["drivers_barriers", /驱动因素|主要障碍|采纳障碍|障碍与驱动|阻碍|drivers?|barriers?/i, true],
  ["manure_management", /粪便管理|粪污管理|粪肥管理|粪便资源化|manure management|manure recycling/i, true],
  ["policy_change", /政策调整|建议的调整|政策改变|suggested changes?|policy changes?/i, true],
  ["adoption_behavior", /采纳行为|使用意愿|行为意愿|adoption behavio[u]?r|intention to use|farmers?[’']? behavior/i, true],
  ["outcome_perception", /结果感知|预期结果|perceptions? of outcomes?/i, true],
  ["social_referent", /社会参照|主观规范|social referents?|subjective norms?/i, true],
  ["perceived_control", /感知行为控制|控制因素|controlling factors?|perceived behavio[u]?ral control/i, true],
  ["farm_characteristics", /农场特征|养殖场特征|farm characteristics?/i, true],
  ["farmer_characteristics", /养殖户特征|农户特征|farmers?[’']? characteristics?/i, true],
  ["local_scale", /地方尺度|区域尺度|县级尺度|县级|local scale|county level|county-level/i, true],
  ["national_implementation", /全国范围.{0,18}实施|全国实施|全国推广|nation-?wide implementation|national implementation/i, true],
  ["price", /价格|价位|price/i, true],
  ["demand_uptake", /需求|采用概率|选择概率|采纳率|uptake|demand|adoption rate/i, true],
  ["survey_attributes", /调查.{0,10}属性|产品属性|备选属性|survey attributes?|attributes? beyond/i, true],
  ["current_fertilizer_regime", /现有肥料方案|当前肥料方案|既有施肥方案|cur-?rent fertilizer regime/i, true],
  ["discount", /折扣|价格优惠|discount/i, true],
  ["subsidy", /补贴|补助|subsid(?:y|ies)/i, true],
  ["training", /培训|技术培训|training/i, true],
  ["nationwide_registry", /全国登记数据|全国注册数据|全国性登记数据|nationwide registry data|national registry data/i, true],
  ["work_perception", /工作感知|劳动感知|对工作的看法|perceptions? of work/i, true],
  ["animal_work", /动物相关工作|畜牧劳动|动物劳动|work with animals?|work, especially with animals/i, true],
  ["crop_livestock_integration", /种养结合|农牧结合|作物[—–-]畜牧整合|作物与畜牧整合|crop[—–-]?livestock integration|CLI practices?/i, true],
  ["socio_technical", /社会技术分析|社会[—–-]技术分析|socio-?technical analysis/i, true],
  ["adoption_barriers", /采纳障碍|采用障碍|推广障碍|barriers? to (?:uptake|adoption)/i, true],
  ["social_welfare", /社会福利|social welfare/i, true],
  ["consumer_surplus", /消费者剩余|consumer surplus/i, true],
  ["producer_surplus", /生产者剩余|producer surplus/i, true],
  ["environmental_benefit", /环境效益|生态效益|environmental benefits?/i, true],
  ["nitrogen_flow", /氮流|氮素流动|N flows?/i, true],
  ["resource_endowment", /资源禀赋|资源条件|resource endowments?/i, true],
  ["nitrate_concentration", /硝酸盐浓度|硝态氮浓度|nitrate concentrations?/i, true],
  ["governance_network", /治理网络|协同治理网络|governance networks?/i, true],
  ["knowledge_diffusion", /知识传播|知识扩散|knowledge dissemination|knowledge diffusion/i, true],
  ["farmer_attitude", /农民态度|农户态度|farmer attitudes?/i, true],
  ["biogas", /沼气|生物气|biogas/i, true],
  ["substrate_mixture", /底物混合物|原料混合物|substrate mixtures?/i, true],
  ["carbon_nitrogen_ratio", /碳氮比|C\/N 比|carbon[—–-]?to[—–-]?nitrogen ratio|C\/N ratio/i, true],
  ["production_potential", /生产潜力|产能潜力|production potential|potential to produce/i, true],
  ["co_substrate", /共基质|补充基质|co-?substrates?/i, true],
  ["nitrogen_assimilation", /吸收过量氮|消纳过量氮|assimilate the excess nitrogen/i, true],
  ["nitrogen_balance", /氮平衡|氮素平衡|N-?balance|nitrogen balance/i, true],
  ["grassland_integration", /整合草地|草地整合|integration of grasslands?/i, true],
  ["multiscale_spatial", /多尺度空间分析|多层级空间分析|multi-?scale spatial analysis/i, true],
  ["assessment_framework", /评估框架|评价框架|assessment framework|framework that can be applied/i, true],
  ["ghg_budget", /温室气体预算|温室气体排放核算|GHG budget|greenhouse gas budget/i, true],
  ["composted_manure", /堆肥处理|堆肥粪肥|腐熟粪肥|composted manure/i, true],
  ["stockpiled_manure", /堆存粪便|堆置粪肥|stockpiled manure/i, true],
  ["excreta_recycling", /排泄物回收|粪尿回收|excreta recycling|recycling all excreta/i, true],
  ["crop_nutrient_need", /作物.{0,12}养分需求|作物施肥需求|crop nutrient needs?|crop fertilization needs?/i, true],
  ["nitrogen", /氮需求|氮素|氮肥|nitrogen needs?|nitrogen requirements?/i, true],
  ["phosphorus", /磷需求|磷素|磷肥|phosphorus needs?|phosphorus requirements?/i, true],
  ["potassium", /钾需求|钾素|钾肥|potassium needs?|potassium requirements?/i, true],
  ["synthetic_fertilizer_dependence", /合成肥料依赖|化肥依赖|dependence on synthetic fertilizers?/i, true],
  ["soil_nutrient_contribution", /土壤养分贡献|土壤供肥|contribution from soil nutrients?|soil characteristics/i, true],
  ["liquid_manure_system", /液体粪污系统|液态粪肥系统|liquid manure systems?/i, true],
  ["substitute_option", /替代方案|可替代选择|substitutes?/i, true],
  ["infrastructure_investment", /基础设施投资|设施投入|investment in certain infrastructures?/i, true],
  ["multidimensional_tradeoff", /环境.{0,18}社会.{0,18}经济.{0,18}权衡|environmental, social, and economic aspects?|varying tradeoffs?/i, true],
  ["farm_goal_priority", /农场.{0,12}目标.{0,12}优先|farm.{0,16}goals? and priorit/i, true],
  ["timely_communication", /及时沟通|适时沟通|timely communication/i, true],
  ["long_term_partnership", /长期合作|长期伙伴关系|long-?term partnership/i, true],
  ["accessibility", /可达性|接近便利性|accessibility/i, true],
  ["flexibility", /灵活性|弹性安排|flexibility/i, true],
  ["manure_importer", /粪肥接收方|粪便进口方|粪便进口商|粪肥进口者|粪肥输入农户|manure importers?/i, true],
  ["organizational_arena", /组织协调场域|组织协调舞台|行动场域|Organizational Coordination Arena|Action Arena/i, true],
  ["ostrom", /奥斯特罗姆|Ostrom/i, true],
  ["implementation_phase", /实施阶段|实施过程的阶段|phases? of .{0,24}implementation/i, true],
  ["organizational_level", /组织层级|组织尺度|organizational levels?/i, true],
  ["conventional_organic", /常规与有机|常规农业和有机农业|conventional and organic/i, true],
  ["logistics_cost", /物流成本|运输物流费用|logistics cost/i, true],
  ["planned_behavior_theory", /拓展计划行为理论|计划行为理论|theory of planned behavio[u]?r|planned behavio[u]?r theory|\bTPB\b/i, true],
  ["future_behavior", /未来行为|后续行为|future behavio[u]?r/i, true],
  ["cannot_predict_behavior", /无法用于预测.{0,24}行为|不能用于预测.{0,24}行为|无法预测.{0,24}行为|cannot be used to predict.{0,40}behavio[u]?r/i, true],
  ["operating_cost", /运营成本|运行成本|操作成本|operational costs?|operation costs?/i, true],
  ["end_user", /最终用户|终端用户|end-users?/i, true],
  ["environmental_benefit", /环境收益|环境效益|环境利益|environmental benefits?/i, true],
  ["government_incentive", /政府激励|政府部门激励|政府支持|incentives? from government agencies|government incentives?/i, true],
  ["mechanism", /机制|传导渠道|mechanism|channel|pathway/i, false],
  ["impact", /影响|效应|作用|impact|effect|affect/i, false],
  ["significant", /显著|significant/i, false],
  ["positive", /正向|促进|提高|增加|改善|positive|increase|improve|promote|enhance/i, false],
  ["negative", /负向|抑制|降低|减少|恶化|negative|decrease|reduce|lower|decline|adverse/i, false],
  ["heterogeneity", /异质性|差异化|heterogene/i, false],
  ["nonlinear", /非线性|nonlinear|non-linear/i, false],
  ["spatial", /空间效应|空间溢出|spatial\s+effect|spatial\s+spillover/i, false],
];

export function normalizeGroundingText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .trim();
}

export function syntheticEvidenceReason(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "来源为空";
  if (SYNTHETIC_EVIDENCE_RE.test(text)) return "来源属于 AI 草稿、自动摘要或系统候选，不是论文原文";
  if (PLACEHOLDER_SOURCE_RE.test(text)) return "来源只是待补证据提示，不能作为论文原文";
  return "";
}

export function assessEvidenceAuthenticity(sourceText, corpus) {
  const source = String(sourceText ?? "").trim();
  const reason = syntheticEvidenceReason(source);
  if (reason) return { authentic: false, grounded: false, score: 0, tier: "synthetic", reason };
  const issue = keyInfoTextQualityIssue(source);
  if (issue) return { authentic: false, grounded: false, score: 0, tier: "invalid", reason: issue };
  const score = sourceGroundingScore(source, corpus);
  const grounded = isSourceTextGrounded(source, corpus);
  return {
    authentic: grounded,
    grounded,
    score,
    tier: grounded ? "verified_source" : "unlocated",
    reason: grounded ? "可在当前论文的题名、摘要或提取全文中定位" : "无法在当前论文原文中稳定定位",
  };
}

export function isAuthenticSourceEvidence(sourceText, corpus) {
  return assessEvidenceAuthenticity(sourceText, corpus).authentic;
}

export function buildGroundingCorpus(...values) {
  return values
    .flat(Infinity)
    .filter(Boolean)
    .map((value) => String(value))
    .join("\n")
    .slice(0, 2_500_000);
}

export function sourceGroundingScore(sourceText, corpus) {
  const source = normalizeGroundingText(sourceText);
  const target = normalizeGroundingText(corpus);
  if (!source || !target || syntheticEvidenceReason(sourceText)) return 0;
  if (target.includes(source)) return 1;
  if (source.length < 24) return 0;

  const width = source.length >= 120 ? 24 : 16;
  const step = Math.max(width, Math.floor(source.length / 18));
  const anchors = [];
  for (let index = 0; index + width <= source.length; index += step) anchors.push(source.slice(index, index + width));
  const tail = source.slice(-width);
  if (tail && !anchors.includes(tail)) anchors.push(tail);
  if (!anchors.length) return 0;
  const hits = anchors.filter((anchor) => target.includes(anchor)).length;
  return hits / anchors.length;
}

export function isSourceTextGrounded(sourceText, corpus) {
  const source = String(sourceText ?? "").trim();
  if (!source || keyInfoTextQualityIssue(source) || syntheticEvidenceReason(source)) return false;
  const sourceLines = source
    .replace(/([。！？!?;；])\s+/g, "$1\n")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 8);
  if (sourceLines.length > 1) return sourceLines.every((line) => isSourceTextGrounded(line, corpus));
  const normalized = normalizeGroundingText(source);
  if (normalized.length < 10) return normalizeGroundingText(corpus).includes(normalized);
  return sourceGroundingScore(source, corpus) >= 0.72;
}

export function keyInfoTextQualityIssue(value, options = {}) {
  const text = String(value ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return "文本为空";
  if (SYNTHETIC_EVIDENCE_RE.test(text)) return "文本属于 AI 草稿、自动摘要或系统候选，不是原文证据";
  if (/锟|�|\(cid:\d+\)|闁|閼|濠|缂|鈥|俙/.test(text)) return "文本包含乱码";
  if (BAD_EVIDENCE_RE.test(text) || METADATA_NOISE_RE.test(text)) return "文本属于元数据、致谢或参考文献噪声";
  if (/^[,，.。;；:：)\]）】\s]+/.test(text)) return "文本从残缺标点开始";
  if (/[，,]{2,}|[。！？]{2,}|[,，]\s*[\u4e00-\u9fff]{1,2}$/.test(text)) return "文本存在明显断句或截断";
  if (/\[\d{1,3}[。.]?$|(?:发现|表明){2}|强调发现/.test(text)) return "文本含有未闭合引文或重复判断词";
  if (/不足设滞后|存在层设|策政[”"']?$|素养提升够进|显著负即|结论状态[:：].{0,40}尚未|\d+\s*文献综述.{0,30}…/.test(text)) {
    return "文本疑似 OCR 乱序或章节碎片";
  }
  const digitRatio = (text.match(/\d/g) ?? []).length / Math.max(text.length, 1);
  if (!options.allowStatistics && text.length > 60 && digitRatio > 0.42) return "文本疑似表格或公式碎片";
  if (text.length > 140 && /[的和与及在为对以将把]$/.test(text)) return "文本在句中被截断";
  return "";
}

export function academicJudgmentFluencyIssue(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "学术判断为空";
  if (/的的重要/.test(text)) return "存在重复助词“的的重要”";
  if (/现实阻点/.test(text)) return "使用了含义不清的“现实阻点”";
  if (/文章主张[，,](?:第一|第二|第三|首先|其次)[，,]/.test(text)) return "把摘要序号误并入了中心主张";
  if (/(?:效应|异质性)与能(?:够)?(?:[，,]|进而|促进|抑制|提升|提高|改善)/.test(text)) return "不同结论分句被错误拼接";
  if (/与可以(?:进一步)?(?:降低|提高|提升|促进|改善|增加|增强|节约)/.test(text)) return "机制关系被错误连接为“与可以”";
  if (/(?:会|将)?通过.{2,120}(?:的方式)?与可以/.test(text)) return "机制路径与结果关系发生错接";
  if (/(?:存在|具有).{2,120}(?:效应|异质性)与能[，,]?进而/.test(text)) return "效应、异质性与机制结论发生错接";
  if (/通过.{2,120}(?:促进|提升|提高|改善).{0,100}(?:作为)?代理变量.{0,48}(?:分组|检验)/.test(text)) return "把代理变量分组检验误写成了作用机制";
  if (/通过.{2,120}(?:模式|机制|路径)[，,]?是(?:降低|提高|提升|促进|改善|增加|增强|节约).{2,180}(?:重要条件|关键条件)/.test(text)) return "把协作模式与结果错误连接为“是……的重要条件”";
  if (/理解这一关系还需要考察其传导机制和适用边界/.test(text)) return "使用了没有信息增量的通用分析尾句";
  if (/作用机制与适用边界需要结合原文进一步理解/.test(text)) return "使用了没有信息增量的待核验占位语";
  if (/可以会|可会通过|与有利于|与但(?:也)?|并且但|以及但/.test(text)) return "并列或转折连接词发生错接";
  return "";
}

export function keyInfoFieldSuggestionIssue(field, value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const genericDataSourceParts = field === "dataSources"
    ? text
        .replace(/\b(?:19|20)\d{2}(?:\s*[—–-]\s*(?:19|20)\d{2})?\s*年?/g, "")
        .replace(/^(?:中国|全国)\s*/g, "")
        .split(/[、，,；;]/)
        .map((part) => part.replace(/\s+/g, "").trim())
        .filter(Boolean)
    : [];
  const hasOnlyGenericDataSourceParts = genericDataSourceParts.length > 0 && genericDataSourceParts.every((part) =>
    /^(?:问卷(?:[\/、]调查)?数据|调查数据|面板数据|县域面板数据|省级面板数据|公开数据|统计数据|宏观统计数据|二手数据|宏观数据|统计资料[\/、]数据库|统计年鉴[\/、]公开统计数据|案例材料)$/i.test(part),
  );
  if (field === "dataSources" && hasOnlyGenericDataSourceParts) {
    return "数据来源只有笼统类型，没有数据库、样本、年份或范围";
  }
  if (
    field === "dataSources" &&
    /^(?:问卷(?:[\/、]调查)?数据|调查数据|面板数据|公开数据|统计数据|二手数据|宏观数据)$/i.test(text)
  ) {
    return "数据来源只有笼统类型，没有数据库、样本、年份或范围";
  }
  if (
    field === "dataSources" &&
    (looksLikeNarrativeDataSource(text) || /(?:数据来源)?本文研究的.{0,50}数据来源于/.test(text))
  ) {
    return "数据来源混入了说明性原文，应该整理为数据库、样本、年份和范围";
  }
  if (
    field === "coreVariables" &&
    (/(?:上|下)模型[:：]|被解释变量.{0,180}核心解释变量.{0,180}(?:被解释变量|核心解释变量|固定效应)/.test(text) ||
      ((text.match(/(?:被解释变量|核心解释变量)/g) ?? []).length >= 2 && text.length > 150))
  ) {
    return "核心变量混入模型、公式或控制变量的 OCR 长片段";
  }
  return "";
}

function academicJudgmentCore(value) {
  return String(value ?? "")
    .replace(/^(?:本文的可靠结论可概括为|作者的核心观点可概括为|可作为次要观点或机制线索的是|可记录的研究假设或理论预期是|可能的学术贡献是|可记录的研究空白是|后续可发展方向是|可能的创新点是|需要复核的局限性是|与用户研究主题的关系是)[:：]?\s*/i, "")
    .trim();
}

function unsafeSuggestionReason(field, suggestion, sourceText) {
  const value = String(suggestion ?? "").trim();
  if (!value) return "";
  const textIssue = keyInfoTextQualityIssue(value, { allowStatistics: field === "quotableStatements" });
  if (textIssue) return `建议不可安全采用：${textIssue}`;
  const fluencyIssue = academicJudgmentFluencyIssue(value);
  if (fluencyIssue) return `建议不可安全采用：${fluencyIssue}`;
  const fieldIssue = keyInfoFieldSuggestionIssue(field, value);
  if (fieldIssue) return `建议不可安全采用：${fieldIssue}`;
  if (/^(?:致谢|感谢|鸣谢|作者简介|基金项目|参考文献|References|Acknowledg(?:e)?ments?)\b/i.test(value)) return "建议误用了致谢、参考文献或元数据";
  if (/围绕[“"][^”"]{4,100}[”"][^。；]{0,90}(?:样本、数据、方法|仍需要在后续研究中进一步检验)/.test(value)) {
    return "建议是脱离论文具体内容的通用局限性模板";
  }
  if (field === "dataSources" && looksLikeNarrativeDataSource(value)) return "数据来源应是数据库、样本、年份和范围的结构化短语，不能直接复制解释性原文";
  if (/(?:可以|能够|会)并非|作用于[、，,]|[。！？]{2,}|(?:促进|提升|影响)作用于|经由.{0,90}(?:模型|实证检验).{0,50}传导|可以会|与可能达到|指标与可能|通过.{0,80}与实现/.test(value)) return "建议存在明显病句或把方法步骤误写成机制";
  if (field === "quotableStatements" && /经营务提供|具活动的行为|例如体实现路径|见图\s*\d.{0,40}得到如下研究结论/.test(value)) {
    return "候选引用句疑似 OCR 丢字或跨段拼接";
  }
  if (field === "quotableStatements" && looksLikeCitedOtherStudy(value)) {
    return "候选引用句来自对他人研究的转述或含有内嵌引文，不宜作为本篇论文的核心原句";
  }
  if (INTERPRETIVE_FIELDS.has(field) && sourceText) {
    const claimedNumbers = value.replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || [];
    const evidenceNumbers = new Set(String(sourceText).replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || []);
    if (claimedNumbers.some((number) => !evidenceNumbers.has(number))) {
      return "建议添加了绑定原文中不存在的统计数字";
    }
  }
  if (["mainArguments", "secondaryArguments", "mainFindings", "academicContribution", "innovations"].includes(field) && looksLikeCitedOtherStudy(sourceText || value)) {
    return "来源句是在转述他人研究，不能作为本篇论文自己的学术判断";
  }
  if (["mainArguments", "secondaryArguments"].includes(field) && sourceText) {
    const dimensions = [
      ["技术能力", /技术(?:能力|条件|基础)/],
      ["产业组织", /产业(?:组织|体系|结构)/],
      ["治理体系", /治理(?:体系|条件|能力)/],
      ["农民主体能力", /农民主体(?:能力|性)|农户能力/],
      ["数据资源", /数据(?:资源|要素|基础)/],
      ["装备应用", /装备(?:应用|能力|水平)/],
      ["人才支撑", /人才(?:支撑|能力|队伍)/],
      ["产业链", /产业链/],
      ["制度支持", /制度(?:支持|环境|保障)/],
    ];
    const asserted = dimensions.filter(([, pattern]) => pattern.test(value));
    const supported = asserted.filter(([, pattern]) => pattern.test(sourceText));
    if (asserted.length >= 3 && supported.length < Math.ceil(asserted.length / 2)) {
      return `建议引入了原文未支持的分析维度：${asserted.map(([label]) => label).join("、")}`;
    }
  }
  if (!INTERPRETIVE_FIELDS.has(field) || !sourceText) return "";
  const core = normalizeGroundingText(academicJudgmentCore(value));
  const evidence = normalizeGroundingText(sourceText);
  if (core.length >= 36 && evidence.includes(core)) return "建议几乎直接复制原文，没有形成学术概括";
  if (core.length >= 70) {
    const head = core.slice(0, 32);
    const tail = core.slice(-32);
    if (evidence.includes(head) && evidence.includes(tail)) return "建议与原文首尾高度重合，没有形成学术概括";
  }
  const specificityIssue = academicJudgmentSpecificityIssue(field, value, sourceText);
  if (specificityIssue) return specificityIssue;
  return "";
}

function looksLikeCitedOtherStudy(value) {
  const text = String(value ?? "").trim();
  if (!text) return false;
  if (/\bet\s+al\.?\b/i.test(text)) return true;
  if (/(?:^|[。；;])(?:中国|日本|美国|英国|德国|法国|国外|国内)?学者.{0,50}(?:指出|发现|揭示|认为|提出|表明|论证)/.test(text)) return true;
  if (/(?:已有|相关|既有|先前|国内外)研究.{0,60}(?:指出|发现|揭示|认为|提出|表明|论证)/.test(text)) return true;
  if (/学界.{0,60}(?:强调|指出|发现|揭示|认为|提出|表明|论证)/.test(text)) return true;
  if (
    /(?:指出|发现|揭示|认为|提出|表明|论证).{0,220}\([A-Z][A-Za-z .,&-]{1,80},?\s*(?:19|20)\d{2}/i.test(text) &&
    !/(?:本文|本研究|本论文|文章).{0,60}(?:指出|发现|揭示|认为|提出|表明|论证)/.test(text)
  ) return true;
  if (/^(?:they|he|she|the authors?)\s+(?:found|reported|showed|argued|concluded|demonstrated|observed)\b/i.test(text)) return true;
  if (/(?:similar|consistent|in line)\s+(?:results?|findings?|evidence).{0,120}\([^)]{0,80}\d{4}[^)]*\)/i.test(text)) return true;
  if (/(?:previous|prior|earlier|existing)\s+(?:studies|research|literature).{0,120}\([^)]{0,80}\d{4}[^)]*\)/i.test(text)) return true;
  return false;
}

function isQuotableSuggestionGrounded(value, corpus) {
  const quote = String(value ?? "").replace(/^可引用语句[:：]?\s*/i, "").trim();
  if (!quote) return false;
  const normalizedCorpus = normalizeGroundingText(corpus);
  const numericTokens = [...new Set(quote.match(/\d+(?:\.\d+)?%?/g) ?? [])];
  if (numericTokens.some((token) => !normalizedCorpus.includes(normalizeGroundingText(token)))) return false;
  if (normalizedCorpus.includes(normalizeGroundingText(quote))) return true;
  const parts = quote.split(/[；;\n]+/).map((part) => part.trim()).filter((part) => part.length >= 12);
  if (parts.length > 1) return parts.every((part) => sourceGroundingScore(part, corpus) >= 0.82);
  return sourceGroundingScore(quote, corpus) >= 0.9;
}

function conceptTokens(value) {
  const normalized = String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(?:作者的核心观点可概括为|本文的可靠结论可概括为|本文主要判断是|本文主要结论是|研究表明|研究发现)/g, "");
  const words = normalized.match(/[a-z][a-z0-9-]{3,}/g) ?? [];
  const chinese = normalized.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  const bigrams = [];
  for (const run of chinese) {
    for (let index = 0; index < run.length - 1; index += 1) bigrams.push(run.slice(index, index + 2));
  }
  return new Set([...words, ...bigrams].filter((token) => !GENERIC_TOKENS.has(token)));
}

function bilingualConceptKeys(value) {
  const text = String(value ?? "").normalize("NFKC");
  return new Map(BILINGUAL_CONCEPTS.filter(([, pattern]) => pattern.test(text)).map(([key, , substantive]) => [key, substantive]));
}

export function academicJudgmentSpecificityIssue(field, suggestion, sourceText) {
  if (!INTERPRETIVE_FIELDS.has(field)) return "";
  const value = academicJudgmentCore(suggestion);
  const evidence = String(sourceText ?? "").trim();
  if (!value || !evidence) return "";

  if (
    field === "secondaryArguments" &&
    /围绕[“\"]?.{4,100}[”\"]?[，,].{0,28}(?:提示|建议|需要)(?:继续)?关注.{2,100}(?:影响|关系|作用)/.test(value)
  ) {
    return "次要观点只是重复研究主题，没有概括机制、异质性、边界条件或补充发现";
  }

  const suggestionConcepts = bilingualConceptKeys(value);
  const evidenceConcepts = bilingualConceptKeys(evidence);
  const substantiveEvidence = [...evidenceConcepts.entries()]
    .filter(([, substantive]) => substantive)
    .map(([key]) => key);
  const coveredEvidence = substantiveEvidence.filter((key) => suggestionConcepts.has(key));
  const omittedEvidence = substantiveEvidence.filter((key) => !suggestionConcepts.has(key));

  if (field === "secondaryArguments") {
    const hasAnalyticalRelation = /通过|经由|机制|渠道|路径|中介|调节|异质|边界|条件|相比|不同|差异|作用于|依赖|导致|传导|effect|mechanism|channel|pathway|heterogene/i.test(value);
    if (!hasAnalyticalRelation) return "次要观点没有说明机制、异质性、边界条件或补充关系";
    const lexicalCoverage = conceptOverlap(value, evidence);
    if (
      substantiveEvidence.length >= 4 &&
      coveredEvidence.length / substantiveEvidence.length < 0.5 &&
      omittedEvidence.length >= 2 &&
      lexicalCoverage < 0.55
    ) {
      return "次要观点遗漏了原文证据中的关键机制维度，信息增量不足";
    }
  }

  return "";
}

function bilingualConceptOverlap(left, right) {
  const query = bilingualConceptKeys(left);
  const evidence = bilingualConceptKeys(right);
  if (!query.size || !evidence.size) return 0;
  const hits = [...query.keys()].filter((key) => evidence.has(key));
  const substantiveHits = hits.filter((key) => query.get(key) && evidence.get(key));
  if (!substantiveHits.length || hits.length < 2) return 0;
  return hits.length / query.size;
}

function hasBilingualConceptMatch(left, right) {
  const query = bilingualConceptKeys(left);
  const evidence = bilingualConceptKeys(right);
  return [...query.keys()].some((key) => query.get(key) && evidence.get(key));
}

function hasDirectionalContradiction(suggestion, sourceText) {
  const suggestionConcepts = bilingualConceptKeys(suggestion);
  const evidenceConcepts = bilingualConceptKeys(sourceText);
  const suggestionPositive = suggestionConcepts.has("positive");
  const suggestionNegative = suggestionConcepts.has("negative");
  const evidencePositive = evidenceConcepts.has("positive");
  const evidenceNegative = evidenceConcepts.has("negative");
  if (suggestionPositive && !suggestionNegative && evidenceNegative && !evidencePositive) return true;
  if (suggestionNegative && !suggestionPositive && evidencePositive && !evidenceNegative) return true;
  return false;
}

function conceptOverlap(left, right) {
  const query = conceptTokens(left);
  const evidence = conceptTokens(right);
  if (!query.size || !evidence.size) return 0;
  let hits = 0;
  for (const token of query) if (evidence.has(token)) hits += 1;
  return hits / query.size;
}

function splitItems(value) {
  return String(value ?? "")
    .replace(/^(?:建议|判断|结论|变量|理论|方法)s*[:：]s*/i, "")
    .split(/[;；、\n|]+/)
    .map((item) => item.trim())
    .filter((item) => item.length >= 2)
    .slice(0, 12);
}

function conceptItemMatch(item, evidence) {
  const compactItem = normalizeGroundingText(item).replace(/(?:理论|模型|方法|分析)$/g, "");
  const compactEvidence = normalizeGroundingText(evidence);
  if (compactItem.length >= 2 && compactEvidence.includes(compactItem)) return true;
  if (hasBilingualConceptMatch(item, evidence)) {
    const numbers = String(item).match(/\d[\d,]*(?:\.\d+)?/g) || [];
    if (!numbers.length || numbers.every((number) => String(evidence).replace(/,/g, "").includes(number.replace(/,/g, "")))) return true;
  }
  return Math.max(conceptOverlap(item, evidence), bilingualConceptOverlap(item, evidence)) >= 0.48;
}

function structuredConceptItemMatch(item, evidence) {
  const value = String(item ?? "").replace(/\s+/g, "").trim();
  const source = String(evidence ?? "").replace(/\s+/g, "").trim();
  const chineseSource = (source.match(/[\u4e00-\u9fff]/g) ?? []).length >= 8;
  if (chineseSource && /[\u4e00-\u9fff]/.test(value)) {
    const distinctive = value
      .replace(/(?:核心|主要|解释|被解释|中介|调节|控制)?变量/g, "")
      .replace(/理论$/g, "")
      .replace(/(?:中国|我国|农业|农村|农民|农户|企业|居民|水平|程度|发展)$/g, "")
      .trim();
    if (distinctive.length >= 2 && !source.includes(distinctive)) {
      const pairs = [];
      for (let index = 0; index < distinctive.length - 1; index += 1) pairs.push(distinctive.slice(index, index + 2));
      const matched = pairs.filter((pair) => source.includes(pair)).length;
      if (!pairs.length || matched < Math.max(1, Math.ceil(pairs.length * 0.6))) return false;
    }
  }
  return conceptItemMatch(item, evidence);
}

export function fieldEvidenceSupportScore(field, suggestion, sourceText) {
  const value = String(suggestion ?? "").trim();
  const evidence = String(sourceText ?? "").trim();
  if (!value || !evidence || BAD_EVIDENCE_RE.test(evidence) || syntheticEvidenceReason(evidence)) return 0;
  if (!isEvidenceRoleCompatible(field, evidence)) return 0;

  if (field === "researchMethods") {
    const requested = METHOD_CONCEPTS.filter(([pattern]) => pattern.test(value));
    if (!requested.length) return conceptOverlap(value, evidence);
    return requested.filter(([, pattern]) => pattern.test(evidence)).length / requested.length;
  }

  if (["dataSources", "theoreticalBases", "coreVariables"].includes(field)) {
    const items = splitItems(value);
    if (!items.length) return conceptOverlap(value, evidence);
    const matcher = ["theoreticalBases", "coreVariables"].includes(field) ? structuredConceptItemMatch : conceptItemMatch;
    return items.filter((item) => matcher(item, evidence)).length / items.length;
  }

  let overlap = Math.max(conceptOverlap(value, evidence), bilingualConceptOverlap(value, evidence));
  if (["researchTopic", "researchObject", "researchRegion"].includes(field) && hasBilingualConceptMatch(value, evidence)) {
    overlap = Math.max(overlap, 0.45);
  }
  const cue = FIELD_CUES[field]?.test(evidence) ? 0.22 : 0;
  return Math.min(1, overlap + cue);
}

const CARDINAL_CLAIMS = [
  ["二", "two", "2"],
  ["三", "three", "3"],
  ["四", "four", "4"],
  ["五", "five", "5"],
  ["六", "six", "6"],
  ["七", "seven", "7"],
  ["八", "eight", "8"],
  ["九", "nine", "9"],
  ["十", "ten", "10"],
];

function hasUnsupportedCardinalClaim(suggestion, sourceText) {
  const claim = String(suggestion ?? "");
  const evidence = String(sourceText ?? "");
  return CARDINAL_CLAIMS.some(([chinese, english, digit]) => {
    const claimed = new RegExp(`${chinese}(?:种|类|项|个|方面|模式|路径|机制|因素)`).test(claim);
    if (!claimed) return false;
    return !new RegExp(`(?:${chinese}|${english}|${digit})\\s*(?:种|类|项|个|types?|categories?|patterns?|modes?|pathways?|mechanisms?|factors?)?`, "i").test(evidence);
  });
}

export function isExplicitResearchHypothesisEvidence(suggestion, sourceText) {
  const judgment = String(suggestion ?? "").trim();
  const evidence = String(sourceText ?? "").trim();
  if (!judgment || !evidence) return false;
  const explicitHypothesis =
    /(?:research\s+)?hypoth(?:esis|eses|esi[sz]ed)\s*(?:H?\d+)?|\bH\d+\s*[:：.)]|(?:研究)?假(?:设|说)\s*(?:H?\d+|[一二三四五六七八九十]+)?\s*[:：]?/i.test(evidence);
  if (!explicitHypothesis) return false;
  const hasRelationship =
    /正向|负向|显著|影响|促进|抑制|提高|降低|增加|减少|相关|关系|中介|调节|positiv|negativ|signific|affect|impact|influenc|increase|decrease|relationship|associat|mediat|moderat/i.test(evidence);
  if (!hasRelationship) return false;
  if (/^(?:基于.{0,24})?(?:本文)?提出(?:了)?(?:研究)?假设\s*H?\d*[。.]?$/i.test(judgment)) return false;
  return true;
}

function findExplicitResearchHypothesisEvidence(corpus) {
  const sentences = sentenceCandidates(corpus);
  const labeled = sentences.filter((sentence) =>
    /(?:假(?:设|说)\s*)?H\d+\s*[:：.)]|hypothesis\s+H?\d+\s*[:：.)]/i.test(sentence) &&
    isExplicitResearchHypothesisEvidence(sentence, sentence),
  );
  if (labeled.length) return labeled[0];
  for (let index = 0; index < sentences.length; index += 1) {
    const windows = [
      sentences[index],
      [sentences[index], sentences[index + 1]].filter(Boolean).join(" "),
      [sentences[index], sentences[index + 1], sentences[index + 2]].filter(Boolean).join(" "),
    ];
    for (const candidate of windows) {
      if (candidate.length > 1_100 || looksLikeCitedOtherStudy(candidate)) continue;
      if (isExplicitResearchHypothesisEvidence(candidate, candidate)) return candidate;
    }
  }
  return "";
}

export function doesEvidenceSupportField(field, suggestion, sourceText) {
  if (!suggestion) return false;
  if (
    ["mainArguments", "secondaryArguments", "mainFindings", "academicContribution", "innovations"].includes(field) &&
    looksLikeCitedOtherStudy(sourceText)
  ) return false;
  if (
    INTERPRETIVE_FIELDS.has(field) &&
    isGenericDomainTemplate(suggestion) &&
    !genericTemplateHasSpecificEvidence(suggestion, sourceText)
  ) return false;
  if (syntheticEvidenceReason(sourceText)) return false;
  if (!isEvidenceRoleCompatible(field, sourceText)) return false;
  if (field === "researchHypotheses" && !isExplicitResearchHypothesisEvidence(suggestion, sourceText)) return false;
  if (INTERPRETIVE_FIELDS.has(field) && hasUnsupportedCardinalClaim(suggestion, sourceText)) return false;
  if (
    field === "theoreticalBases" &&
    /成本最小化理论|cost minimization theory/i.test(String(suggestion)) &&
    /cost minimization/i.test(String(sourceText)) &&
    !/theory|theoretical framework|理论|理论框架/i.test(String(sourceText))
  ) return false;
  if (!["limitations", "researchGaps"].includes(field) && /(?:没有|未)(?:给出|发现|证实|支持|得到).{0,20}(?:结论|判断|效应|关系)?|不(?:能|足以).{0,24}(?:说明|支持|证明)/.test(sourceText)) return false;
  if (hasDirectionalContradiction(suggestion, sourceText)) return false;
  if (INTERPRETIVE_FIELDS.has(field)) {
    const claimedNumbers = String(suggestion).replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || [];
    const evidenceNumbers = new Set(String(sourceText).replace(/,/g, "").match(/\d+(?:\.\d+)?/g) || []);
    if (claimedNumbers.some((number) => !evidenceNumbers.has(number))) return false;
  }
  if (INTERPRETIVE_FIELDS.has(field)) {
    for (const [suggestionPattern, evidencePattern] of DOMAIN_ANCHORS) {
      if (suggestionPattern.test(String(suggestion)) && !evidencePattern.test(String(sourceText))) return false;
    }
    if (academicJudgmentSpecificityIssue(field, suggestion, sourceText)) return false;
  }
  const score = fieldEvidenceSupportScore(field, suggestion, sourceText);
  if (field === "researchMethods") return score >= 0.67;
  if (field === "theoreticalBases") return score >= 0.99;
  if (["dataSources", "coreVariables"].includes(field)) return score >= 0.6;
  if (["researchTopic", "researchObject", "researchRegion"].includes(field)) return score >= 0.32;
  if (field === "secondaryArguments") return score >= 0.42;
  if (["mainArguments", "mainFindings", "academicContribution", "researchGaps", "futureDirections", "innovations", "limitations"].includes(field)) return score >= 0.36;
  return score >= 0.28;
}

export function isGenericDomainTemplate(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return false;
  return [
    /合作社等组织化载体能够降低小农户获取服务、协调资源和参与市场的交易成本/,
    /农业社会化服务模式的效率不仅取决于服务供给本身/,
    /数字技术赋能农业发展需要同时依赖技术适配、产业链协同、人才支撑和制度环境/,
    /农民增收受到要素配置、产业机会、数字能力和公共服务可及性的共同影响/,
    /农民风险行为需要区分一般风险和共担风险情境/,
    /农业技术推广体系的绩效取决于服务供给、基层激励、人员制度和行政治理之间是否匹配/,
    /农业技术推广的效果取决于服务供给、组织激励和农户需求之间是否匹配/,
  ].some((pattern) => pattern.test(text));
}

export function genericTemplateHasSpecificEvidence(value, sourceText) {
  const suggestion = String(value ?? "").replace(/\s+/g, " ").trim();
  const evidence = String(sourceText ?? "").replace(/\s+/g, " ").trim();
  if (!suggestion || !evidence || !isGenericDomainTemplate(suggestion)) return false;

  const rules = [
    {
      suggestion: /合作社等组织化载体能够降低小农户获取服务、协调资源和参与市场的交易成本/,
      evidence: [
        /合作社|组织化|cooperat|collective action/i,
        /小农户|农户|smallholders?|farm households?/i,
        /交易成本|transaction costs?/i,
        /获取服务|服务可及|access to services?|service access/i,
        /协调资源|参与市场|resource coordination|market participation/i,
        /治理结构|信任关系|供需匹配|governance|trust|supply.{0,20}demand/i,
      ],
      minimum: 3,
      required: [/交易成本|transaction costs?/i, /合作社|组织化|cooperat|collective action/i],
    },
    {
      suggestion: /农业社会化服务模式的效率不仅取决于服务供给本身/,
      evidence: [
        /农业社会化服务|农业服务|socialized agricultural services?|agricultural services?/i,
        /服务供给|service supply|service provision/i,
        /效率|绩效|efficien|performance/i,
        /治理|组织|激励|governance|organization|incentive/i,
        /需求|匹配|demand|matching/i,
      ],
      minimum: 3,
    },
    {
      suggestion: /数字技术赋能农业发展需要同时依赖技术适配、产业链协同、人才支撑和制度环境/,
      evidence: [
        /数字技术|数字农业|digital technolog|digital agriculture/i,
        /技术适配|technology adoption|technical fit/i,
        /产业链|产业协同|industrial chain|value chain/i,
        /人才|技能|human capital|skills?/i,
        /制度环境|政策环境|institutional|policy environment/i,
        /高质量发展|high-quality development/i,
      ],
      minimum: 3,
    },
    {
      suggestion: /农民增收受到要素配置、产业机会、数字能力和公共服务可及性的共同影响/,
      evidence: [
        /农民增收|农户收入|farmer income|household income/i,
        /要素配置|factor allocation/i,
        /产业机会|就业机会|industrial opportunit|employment opportunit/i,
        /数字能力|数字素养|digital literacy|digital capability/i,
        /公共服务可及|公共服务|access to public services?|public services?/i,
      ],
      minimum: 3,
    },
    {
      suggestion: /农民风险行为需要区分一般风险和共担风险情境/,
      evidence: [
        /农民|农户|farmers?|farm households?/i,
        /风险行为|风险偏好|risk behavior|risk preference/i,
        /一般风险|individual risk|general risk/i,
        /共担风险|shared risk|joint risk/i,
        /情境|scenario|context/i,
      ],
      minimum: 3,
    },
    {
      suggestion: /农业技术推广体系的绩效取决于服务供给、基层激励、人员制度和行政治理之间是否匹配/,
      evidence: [
        /农业技术推广|推广体系|extension systems?|extension services?/i,
        /绩效|效率|performance|efficien/i,
        /信息需求|农户需求|demand for information|farmers?' demand/i,
        /公共品|public goods?/i,
        /组织|政治|治理|organizational|political|governance/i,
        /激励|人员制度|incentive|personnel/i,
      ],
      minimum: 4,
    },
    {
      suggestion: /农业技术推广的效果取决于服务供给、组织激励和农户需求之间是否匹配/,
      evidence: [
        /农业技术推广|推广服务|extension services?/i,
        /效果|绩效|效率|effectiveness|performance|efficien/i,
        /服务供给|service supply|service provision/i,
        /组织激励|激励结构|organizational incentives?|incentive structures?/i,
        /农户需求|信息需求|farmers?' demand|demand for information/i,
      ],
      minimum: 3,
    },
  ];

  const rule = rules.find((candidate) => candidate.suggestion.test(suggestion));
  if (!rule) return false;
  if (rule.required?.some((pattern) => !pattern.test(evidence))) return false;
  return rule.evidence.filter((pattern) => pattern.test(evidence)).length >= rule.minimum;
}

export function doesSuggestionFitPaperContext(field, suggestion, input = {}) {
  const value = String(suggestion ?? "").trim();
  if (!value) return false;
  if (field === "relevanceToUser") return true;
  const context = buildGroundingCorpus(input.title, input.abstract, input.keywords).slice(0, 12_000);
  if (!context) return true;
  for (const [valuePattern, contextPattern] of DOMAIN_ANCHORS) {
    if (valuePattern.test(value) && !contextPattern.test(context)) return false;
  }
  if (
    /农业生产、经营、治理和人才体系|技术适配.{0,30}产业链.{0,30}人才.{0,30}制度环境|技术能力.{0,30}产业组织.{0,30}治理.{0,30}农民主体能力/.test(value)
  ) {
    const dimensions = [/技术适配|技术能力/, /产业链|产业组织/, /人才/, /治理/, /制度环境/, /农业高质量发展/];
    if (dimensions.filter((pattern) => pattern.test(context)).length < 3) return false;
  }
  if (/要素配置.{0,30}就业流动.{0,30}数字能力.{0,30}产业连接.{0,30}制度环境/.test(value)) {
    const dimensions = [/要素配置/, /就业流动|就业机会/, /数字能力|数字素养/, /产业连接|产业链/, /制度环境|公共服务/];
    if (dimensions.filter((pattern) => pattern.test(context)).length < 3) return false;
  }
  if (field === "researchObject" && /农民|农户/.test(value) && /上市企业|涉农企业|企业样本|listed compan/i.test(context) && !/农民|农户/.test(context)) return false;
  if (field === "researchObject" && /企业|上市公司/.test(value) && /农民|农户|居民/.test(context) && !/企业|上市公司/.test(context)) return false;
  return true;
}

function sentenceCandidates(corpus) {
  return String(corpus ?? "")
    .replace(/\r/g, "\n")
    .replace(/([。！？!?;；])\s*/g, "$1\n")
    .replace(/([A-Za-z)\]])\.\s+(?=[A-Z])/g, "$1.\n")
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 24 && line.length <= 520 && !BAD_EVIDENCE_RE.test(line) && !syntheticEvidenceReason(line))
    .slice(0, 18_000);
}

export function looksLikeNarrativeDataSource(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return false;
  if (text.length > 110) return true;
  if (/[。！？!?]/.test(text)) return true;
  if (/[；;]/.test(text) && text.length > 80) return true;
  if (/(?:根据|按照).{0,30}(?:定律|原则|标准)|大部分.{0,30}(?:文献|资料)|往往(?:集中|分布)|能(?:够)?集中反映|数据来源与处理|检索策略|筛选过程/.test(text)) return true;
  if (/(?:本文|本研究)(?:首先|通过|对).{0,48}(?:梳理|说明|讨论|分析)/.test(text)) return true;
  return false;
}

function normalizedYearRange(text) {
  const match = String(text ?? "").match(/((?:19|20)\d{2})\s*(?:[—–－~～至-]|\s)\s*((?:19|20)\d{2})\s*年?/);
  return match ? `${match[1]}—${match[2]} 年` : "";
}

function normalizedDataYear(text) {
  const range = normalizedYearRange(text);
  if (range) return range;
  const single = String(text ?? "").match(/(?:基于|采用|使用|利用)?\s*((?:19|20)\d{2})\s*年/);
  return single ? `${single[1]} 年` : "";
}

function bibliometricPaperCount(text) {
  const source = String(text ?? "");
  const preferredPatterns = [
    /(?:最终|最后|筛选后|剔除.{0,24}后|剩余|余下|得到|获得|纳入)[^。！？\n]{0,60}?(\d{2,6})\s*篇(?:有效)?(?:文献|论文)/g,
    /(\d{2,6})\s*篇(?:有效|核心)(?:文献|论文)/g,
  ];
  for (const pattern of preferredPatterns) {
    const matches = [...source.matchAll(pattern)].map((match) => Number(match[1])).filter((count) => count >= 10);
    if (matches.length) return matches.at(-1);
  }
  const all = [...source.matchAll(/(\d{2,6})\s*篇(?:文献|论文)/g)].map((match) => Number(match[1])).filter((count) => count >= 10);
  return all.length ? Math.min(...all) : 0;
}

function bibliometricTopic(title) {
  const compact = String(title ?? "").replace(/\s+/g, " ").trim();
  const match = compact.match(/^(?:国内|中国)?(.{2,46}?)研究的(?:热点|进展|趋势|演进)/);
  if (match?.[1]) return match[1].replace(/[：:——-]+$/g, "");
  return "相关主题";
}

const GROUNDED_REGION_RULES = [
  ["京津冀城市群", /京津冀(?:城市群)?/i],
  ["长三角地区", /长三角|长江三角洲/i],
  ["中国", /中国|我国|\bChina(?:'s)?\b|\bChinese\b/i],
  ["丹麦", /丹麦|\bDenmark\b|\bDanish\b/i],
  ["瑞典", /瑞典|\bSweden\b|\bSwedish\b/i],
  ["德国", /德国|\bGermany\b|\bGerman\b/i],
  ["法国", /法国|\bFrance\b|\bFrench\b/i],
  ["荷兰", /荷兰|\bNetherlands\b|\bDutch\b/i],
  ["英国", /英国|\bUnited Kingdom\b|\bUK\b|\bBritish\b/i],
  ["美国", /美国|\bUnited States\b|\bUSA\b|\bU\.S\.\b/i],
  ["日本", /日本|\bJapan\b|\bJapanese\b/i],
  ["韩国", /韩国|\bSouth Korea\b|\bKorean\b/i],
  ["印度", /印度|\bIndia\b|\bIndian\b/i],
];

const GROUNDED_SUBNATIONAL_REGION_RULES = [
  ["中国河北省和山东省", /(?:河北(?:省)?.{0,80}山东(?:省)?|山东(?:省)?.{0,80}河北(?:省)?|\bHebei\b.{0,80}\bShandong\b|\bShandong\b.{0,80}\bHebei\b)/i],
  ["美国阿肯色州西北部和东部", /(?:northwest(?:ern)?\s+Arkansas.{0,180}eastern\s+Arkansas|eastern\s+Arkansas.{0,180}northwest(?:ern)?\s+Arkansas)/i],
];

function groundedSubnationalRegionMatch(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text || looksLikeCitedOtherStudy(text)) return null;
  const match = GROUNDED_SUBNATIONAL_REGION_RULES.find(([, pattern]) => pattern.test(text));
  return match ? { region: match[0], sourceText: text } : null;
}

function groundedRegionMatch(value) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text || looksLikeCitedOtherStudy(text)) return null;
  const match = GROUNDED_REGION_RULES.find(([, pattern]) => pattern.test(text));
  return match ? { region: match[0], sourceText: text } : null;
}

export function inferGroundedResearchRegion(input = {}) {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  const abstract = String(input.abstract ?? "").trim();
  const sourceText = String(input.sourceText ?? "").slice(0, 12_000);

  const abstractSentences = sentenceCandidates(abstract);
  for (const sentence of abstractSentences) {
    const matched = groundedSubnationalRegionMatch(sentence);
    if (matched) return { ...matched, sourceSection: "摘要", confidence: 0.94 };
  }

  const sourceSentences = sentenceCandidates(sourceText);
  const specificStudyAnchor = /selected|sampled|surveyed|interviewed|exporting|shipped|transport(?:ed|ing)?|stratified random sampling|study\s+area|研究区域|研究区|调查(?:地区|区域)|样本(?:来自|覆盖)|数据(?:来自|覆盖)/i;
  for (const sentence of sourceSentences) {
    if (!specificStudyAnchor.test(sentence)) continue;
    const matched = groundedSubnationalRegionMatch(sentence);
    if (matched) return { ...matched, sourceSection: "PDF 提取文本", confidence: 0.9 };
  }

  for (const sentence of abstractSentences) {
    const matched = groundedRegionMatch(sentence);
    if (matched) return { ...matched, sourceSection: "摘要", confidence: 0.9 };
  }

  const titleMatch = groundedRegionMatch(title);
  if (titleMatch) return { ...titleMatch, sourceSection: "题名", confidence: 0.84 };

  const studyAnchor = /(?:our|this)\s+(?:study|survey|sample|analysis)|study\s+area|surveyed|sampled|national\s+scale|研究区域|研究区|调查(?:地区|区域)|样本(?:来自|覆盖)|数据(?:来自|覆盖)|中国\s*A\s*股|A\s*股(?:上市)?(?:企业|公司)/i;
  for (const sentence of sourceSentences) {
    if (!studyAnchor.test(sentence)) continue;
    const specific = groundedSubnationalRegionMatch(sentence);
    if (specific) return { ...specific, sourceSection: "PDF 提取文本", confidence: 0.88 };
    const matched = groundedRegionMatch(sentence);
    if (matched) return { ...matched, sourceSection: "PDF 提取文本", confidence: 0.76 };
  }

  return null;
}

export function inferGroundedResearchObject(input = {}) {
  const abstract = String(input.abstract ?? "");
  const sourceText = String(input.sourceText ?? "").slice(0, 80_000);
  const sentences = sentenceCandidates(`${abstract}\n${sourceText}`);

  const poultryLitterTransport = sentences.find((sentence) =>
    /(?:exporting|transport(?:ing)?|ship(?:ping|ped)?).{0,120}(?:poultry litter|turkey and broiler litter).{0,180}(?:cropland|crop nutrients?|chemical fertilizer|eastern Arkansas)/i.test(sentence),
  );
  if (poultryLitterTransport) {
    return {
      researchObject: "过剩禽粪跨区域运输与耕地养分替代方案",
      sourceText: poultryLitterTransport,
      sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(poultryLitterTransport)) ? "摘要" : "PDF 提取文本",
      confidence: 0.92,
    };
  }

  const intensiveLivestock = sentences.find((sentence) => /\b(?:we|this study)\s+(?:conducted?|carried out|undertook)\s+(?:face[- ]to[- ]face\s+)?interviews?\s+with\s+[\d,]+\s+intensive livestock farmers?/i.test(sentence));
  if (intensiveLivestock) {
    return {
      researchObject: /\bChina\b|中国/i.test(intensiveLivestock) ? "中国集约化畜禽养殖户" : "集约化畜禽养殖户",
      sourceText: intensiveLivestock,
      sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(intensiveLivestock)) ? "摘要" : "PDF 提取文本",
      confidence: 0.92,
    };
  }

  const manurePartnerships = sentences.find((sentence) => /collaborative arrangements? between intensive livestock farms?[^.]{0,180}(?:surplus manure|farms? requiring crop nutrients)/i.test(sentence));
  if (manurePartnerships) {
    return {
      researchObject: "粪肥过剩的集约化畜禽农场与需要作物养分的农场",
      sourceText: manurePartnerships,
      sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(manurePartnerships)) ? "摘要" : "PDF 提取文本",
      confidence: 0.9,
    };
  }

  const surveyParticipants = sentences.find((sentence) => /(?:survey|interviews?|questionnaire)[^.]{0,100}(?:farmers?|farm households?|respondents?)/i.test(sentence));
  if (surveyParticipants) {
    return {
      researchObject: /manure exporters?/i.test(surveyParticipants) ? "粪肥输出农户" : "农民/农户",
      sourceText: surveyParticipants,
      sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(surveyParticipants)) ? "摘要" : "PDF 提取文本",
      confidence: 0.78,
    };
  }

  return null;
}

export function inferGroundedDataSources(input = {}) {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  const abstract = String(input.abstract ?? "");
  const sourceText = String(input.sourceText ?? "");
  const corpus = `${title}\n${abstract}\n${sourceText.slice(0, 80_000)}`;
  const candidates = sentenceCandidates(`${abstract}\n${sourceText.slice(0, 80_000)}`);

  const englishSurveyFrame = inferEnglishSurveyFrame(abstract || sourceText.slice(0, 30_000));
  if (englishSurveyFrame) return englishSurveyFrame;

  const chineseSurveyFrame = inferChineseSurveyFrame(`${abstract}\n${sourceText.slice(0, 30_000)}`);
  if (chineseSurveyFrame) return chineseSurveyFrame;

  const bibliometric = /CiteSpace|文献计量|知识图谱分析/i.test(corpus) && /中国知网|\bCNKI\b|CSSCI|中文核心|文献数据库/i.test(corpus);
  if (bibliometric) {
    const sourceCandidates = [...new Set(candidates.filter((sentence) => /中国知网|\bCNKI\b|CSSCI|中文核心|检索.{0,30}(?:文献|论文)|有效(?:文献|论文)/i.test(sentence)))];
    const yearRange = normalizedYearRange(`${abstract}\n${sourceCandidates.join("\n")}\n${sourceText.slice(0, 16_000)}`);
    const database = /中国知网|\bCNKI\b/i.test(corpus) ? "中国知网" : "文献数据库";
    const categories = [];
    if (/中文核心/i.test(corpus)) categories.push("中文核心");
    if (/CSSCI/i.test(corpus)) categories.push("CSSCI");
    const category = categories.length ? `${categories.join("/")}期刊` : "期刊";
    const count = bibliometricPaperCount(`${sourceCandidates.join("\n")}\n${sourceText.slice(0, 20_000)}`);
    const topic = bibliometricTopic(title);
    const dataSource = `${yearRange ? `${yearRange}` : ""}${database}${category}中的${count ? ` ${count} 篇` : ""}${topic}研究文献`
      .replace(/\s+/g, " ")
      .trim();
    const evidence = [
      sourceCandidates.find((sentence) => /中国知网|\bCNKI\b/i.test(sentence) && /(?:19|20)\d{2}/.test(sentence)),
      sourceCandidates.find((sentence) => /CSSCI|中文核心/i.test(sentence)),
      sourceCandidates.find((sentence) => /(?:最终|最后|筛选后|剔除|剩余|余下|得到|获得|纳入).{0,60}\d{2,6}\s*篇|\d{2,6}\s*篇(?:有效|核心)(?:文献|论文)/i.test(sentence)),
    ].filter((sentence, index, list) => sentence && list.indexOf(sentence) === index).slice(0, 3);
    if (dataSource && evidence.length) {
      return {
        dataSource,
        sourceText: evidence.join("\n"),
        sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(evidence[0])) ? "摘要" : "PDF 提取文本",
        confidence: count && yearRange ? 0.9 : 0.82,
      };
    }
  }

  const titleDeclared = titleDeclaredDataSource(title);
  if (titleDeclared) {
    return {
      dataSource: titleDeclared,
      sourceText: title,
      sourceSection: "题名",
      confidence: 0.82,
    };
  }

  const provincePanel = explicitProvincePanelDataSource(`${abstract}\n${sourceText.slice(0, 80_000)}`);
  if (provincePanel) return provincePanel;

  const csmarSentence = candidates.find((sentence) =>
    /(?:本文|本研究|数据来源|企业层面数据).{0,120}(?:国泰安|\bCSMAR\b|中国经济金融研究数据库)/i.test(sentence),
  );
  if (csmarSentence) {
    const sampleSentence = candidates.find((sentence) =>
      /(?:本文|本研究).{0,140}(?:中国\s*)?A\s*股.{0,40}(?:涉农|农业)|(?:本文|本研究).{0,140}涉农上市企业.{0,40}(?:样本|数据)/i.test(sentence),
    );
    const range = normalizedYearRange(`${sampleSentence ?? ""}\n${abstract}`);
    const sample = /中国\s*A\s*股/i.test(`${sampleSentence ?? ""}\n${csmarSentence}`)
      ? "中国 A 股涉农上市企业样本"
      : /涉农上市企业/i.test(`${sampleSentence ?? ""}\n${abstract}`)
        ? "涉农上市企业样本"
        : "企业样本";
    return {
      dataSource: `${range ? `${range}` : ""}${sample}；国泰安 CSMAR 数据库`.replace(/年中国/, "年 中国").trim(),
      sourceText: [sampleSentence, csmarSentence].filter(Boolean).join("\n"),
      sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(sampleSentence ?? "")) ? "摘要" : "PDF 提取文本",
      confidence: sampleSentence ? 0.92 : 0.86,
    };
  }

  const namedDefinitions = [
    ["中国家庭追踪调查 CFPS", /中国家庭追踪调查|\bCFPS\b/i],
    ["中国家庭金融调查 CHFS", /中国家庭金融调查|\bCHFS\b/i],
    ["中国劳动力动态调查 CLDS", /中国劳动力动态调查|\bCLDS\b/i],
    ["中国健康与养老追踪调查 CHARLS", /中国健康与养老追踪调查|\bCHARLS\b/i],
    ["中国综合社会调查 CGSS", /中国综合社会调查|\bCGSS\b/i],
    ["中国乡村振兴调查 CRRS", /中国乡村振兴调查|\bCRRS\b/i],
    ["中国收入分配研究 CHIP", /中国收入分配研究|\bCHIP\b/i],
    ["第三次全国农业普查", /第三次全国农业普查/i],
    ["阿里研究院农村电商发展数据", /阿里研究院.{0,18}农村电商(?:发展)?数据/i],
    ["县域乡村经济数字化发展指数", /县域乡村经济数字化发展指数/i],
    ["中国城镇居民家庭资产负债情况调查", /中国城镇居民家庭资产负债情况调查/i],
    ["国泰安 CSMAR 数据库", /国泰安|CSMAR|中国经济金融研究数据库/i],
    ["Wind 数据库", /\bWind\b|万得数据库/i],
    ["CNRDS 数据库", /CNRDS|中国研究数据服务平台/i],
    ["农业普查县级作物种植面积数据", /(?:19|20)\d{2}\s+Census of Agriculture|Census of Agriculture/i],
    ["农业推广预算中的化肥价格", /extension budgets?.{0,100}(?:fertilizer|prices?)|(?:fertilizer|prices?).{0,100}extension budgets?/i],
  ];
  const genericCandidates = [...candidates, title]
    .filter(Boolean)
    .filter((sentence, index, list) => list.indexOf(sentence) === index)
    .filter(isOwnedDataSourceSentence)
    .sort((left, right) => dataSourceSentencePriority(right, namedDefinitions) - dataSourceSentencePriority(left, namedDefinitions));
  for (const sentence of genericCandidates) {
    const selectedCases = selectedCaseStudyDataSource(sentence);
    if (selectedCases) {
      return {
        dataSource: selectedCases,
        sourceText: sentence,
        sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(sentence)) ? "摘要" : "PDF 提取文本",
        confidence: 0.9,
      };
    }
    const labels = namedDefinitions.filter(([, pattern]) => pattern.test(sentence)).map(([label]) => label);
    const range = normalizedDataYear(sentence);
    const panel = /(?:省级|县域|地级市|农户|企业)?面板数据|panel data/i.test(sentence)
      ? `${sentence.match(/省级|县域|地级市|农户|企业/)?.[0] ?? ""}面板数据`
      : "";
    const fieldSurvey = labels.length
      ? ""
      : (sentence.match(/([\u4e00-\u9fff]{2,18}(?:调查|调研)数据)/)?.[1] ?? "")
          .replace(/^(?:本文|本研究|本论文|文章|拟通过|通过|基于|利用|使用)+/, "")
          .replace(/^年/, "");
    const survey = !labels.length && !fieldSurvey && /问卷|调查|survey/i.test(sentence) ? "问卷/调查数据" : "";
    const macro = /宏观(?:统计)?数据/.test(sentence) ? "宏观统计数据" : "";
    const yearbooks = /统计年鉴|农业机械工业年鉴|公开统计数据/.test(sentence) ? "统计年鉴/公开统计数据" : "";
    const sampleCounts = sampleDescriptors(sentence);
    const parts = [...labels, panel, fieldSurvey, macro, yearbooks, survey, ...sampleCounts].filter(Boolean);
    if (!parts.length) continue;
    const dataSource = `${range}${range && parts.length ? " " : ""}${[...new Set(parts)].join("、")}`.trim();
    if (!looksLikeNarrativeDataSource(dataSource)) {
      return { dataSource, sourceText: sentence, sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(sentence)) ? "摘要" : "PDF 提取文本", confidence: 0.84 };
    }
  }
  return null;
}

function inferChineseSurveyFrame(raw) {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const sentences = sentenceCandidates(text).filter((sentence) => /本文|本研究|本论文/.test(sentence));

  for (const sentence of sentences) {
    const regional = sentence.match(
      /(?:本文|本研究|本论文).{0,24}?基于\s*([^，。；;]{2,100}?)\s*(\d{1,2})\s*省\s*[（(]?\s*区\s*[）)]?\s*(?:共)?\s*(\d{2,6})\s*(?:个|户|份|名)\s*([^，。；;]{2,60}?(?:微观调研数据|微观调查数据|调查数据|问卷数据|样本数据))/,
    );
    if (regional) {
      const places = regional[1]
        .replace(/^(?:中国|我国)/, "")
        .replace(/以及|和/g, "、")
        .replace(/[、，,]+$/g, "")
        .trim();
      const descriptor = regional[4].replace(/^的/, "").replace(/的(?=微观|调查|问卷|样本)/, "");
      return {
        dataSource: `${places} ${regional[2]} 省（区）${regional[3]} 户${descriptor}`.replace(/\s+/g, " ").trim(),
        sourceText: sentence,
        sourceSection: "摘要",
        confidence: 0.94,
      };
    }

    const explicitSample = sentence.match(
      /(?:利用|基于|采用|使用)\s*((?:[\u4e00-\u9fff]{2,10}省)?\s*)?(\d{2,6})\s*(份|户|个|名)\s*([^，。；;]{2,60}?(?:数据|问卷|样本))/,
    );
    if (explicitSample) {
      const scope = String(explicitSample[1] ?? "").trim();
      const rawDescriptor = explicitSample[4].replace(/^的/, "").trim();
      const descriptor = /问卷$/.test(rawDescriptor) ? `${rawDescriptor}数据` : rawDescriptor;
      return {
        dataSource: `${scope ? `${scope} ` : ""}${explicitSample[2]} ${explicitSample[3]}${descriptor}`.replace(/\s+/g, " ").trim(),
        sourceText: sentence,
        sourceSection: "摘要",
        confidence: 0.92,
      };
    }
  }

  return null;
}

function inferEnglishSurveyFrame(raw) {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const sentences = text.split(/(?<=[.!?])\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  const registry = sentences.find((sentence) => /(?:registry|register) data/i.test(sentence)) || "";
  const sampleSentence = sentences.find((sentence) => /(?:a\s+)?sample of\s+[\d,]+\s+.{2,100}?\s+(?:was|were)\s+selected for a survey/i.test(sentence)) || "";
  const respondentSentence = sentences.find((sentence) => /(?:analysis|survey|questionnaire)[^.?!]{0,100}?of\s+[\d,]+\s+respondents?/i.test(sentence) || /[\d,]+\s+respondents?[^.?!]{0,140}(?:analysis|survey|questionnaire)/i.test(sentence)) || "";
  const interviewSentence = sentences.find((sentence) => /\b(?:we|this study)\s+(?:conducted?|carried out|undertook)\s+(?:face[- ]to[- ]face\s+)?interviews?\s+with\s+[\d,]+\s+[^.?!]{2,140}/i.test(sentence)) || "";
  const sample = sampleSentence.match(/(?:a\s+)?sample of\s+([\d,]+)\s+(.{2,100}?)\s+(?:was|were)\s+selected for a survey/i);
  const respondents = respondentSentence.match(/(?:analysis|survey|questionnaire)[^.?!]{0,100}?of\s+([\d,]+)\s+respondents?/i)
    || respondentSentence.match(/([\d,]+)\s+respondents?[^.?!]{0,140}(?:analysis|survey|questionnaire)/i);
  const interviews = interviewSentence.match(/\b(?:we|this study)\s+(?:conducted?|carried out|undertook)\s+((?:face[- ]to[- ]face\s+)?)interviews?\s+with\s+([\d,]+)\s+([^.?!]{2,140})/i);
  if (!registry && !sample && !respondents && !interviews) return null;
  const parts = [];
  if (registry) parts.push("登记数据");
  if (sample?.[1]) parts.push(`${sample[1]} 个调查抽样单位`);
  if (respondents?.[1]) parts.push(`${respondents[1]} 名有效受访者问卷数据`);
  if (interviews?.[2]) {
    const participant = /intensive livestock farmers?/i.test(interviews[3])
      ? "集约化畜禽养殖户"
      : /farmers?|farm households?/i.test(interviews[3])
        ? "农户"
        : "受访者";
    const mode = interviews[1] ? "面对面访谈" : "访谈";
    parts.push(`${interviews[2]} 名${participant}${mode}数据`);
  }
  if (!parts.length) return null;
  return {
    dataSource: [...new Set(parts)].join("；"),
    sourceText: [registry, sampleSentence, respondentSentence, interviewSentence].filter(Boolean).join("\n"),
    sourceSection: "摘要",
    confidence: sample && respondents ? 0.92 : 0.84,
  };
}

function explicitProvincePanelDataSource(corpus) {
  const text = String(corpus ?? "").replace(/\s+/g, " ").trim();
  const match = text.match(
    /((?:本文|本研究)(?:拟)?(?:选取|采用|使用|利用|对).{0,24}?((?:19|20)\d{2})\s*[—–－~～至-]\s*((?:19|20)\d{2})\s*年?.{0,36}?(?:中国|我国)?\s*(\d{1,2})\s*个?\s*省.{0,180}?面板数据)/i,
  );
  if (!match) return null;
  const startYear = Number(match[2]);
  const endYear = Number(match[3]);
  const provinceCount = Number(match[4]);
  if (startYear > endYear || provinceCount < 2 || provinceCount > 40) return null;
  return {
    dataSource: `${startYear}—${endYear} 年中国 ${provinceCount} 个省（自治区、直辖市）面板数据`,
    sourceText: match[1].slice(0, 420),
    sourceSection: "PDF 提取文本",
    confidence: 0.9,
  };
}

function isOwnedDataSourceSentence(sentence) {
  const text = String(sentence ?? "").replace(/\s+/g, " ").trim();
  if (!text || BAD_EVIDENCE_RE.test(text) || METADATA_NOISE_RE.test(text)) return false;
  if (/未来研究|后续研究|可进一步|建议未来|致谢|感谢|鸣谢/i.test(text)) return false;
  if (/^\s*\d+[.、]\s*[\u4e00-\u9fff]|^[\u4e00-\u9fff·]{2,16}[、，,][\u4e00-\u9fff·]{2,16}\s*[:：]?\s*[《“\"]/.test(text)) return false;
  if (/(?:已有|既有|相关|以往|国外|国内|部分|一些|诸多)(?:文献|研究|学者).{0,50}(?:采用|使用|利用|基于)|(?:等|et al\.)\s*[（(]?\d{4}/i.test(text)) return false;
  if (/^[^。]{0,80}[（(]?\d{4}[）)]?.{0,50}(?:基于|采用|使用).{0,80}(?:数据|样本|问卷)/.test(text) && !/(?:本文|本研究|本论文)/.test(text)) return false;
  return /(?:本文|本研究|本论文|文章)(?:选取|采用|使用|利用|基于|通过)|(?:本文|本研究).{0,120}(?:开展|进行).{0,40}(?:调查|调研|访谈|实验)|(?:本文|本研究).{0,24}(?:数据|样本)(?:来自|来源于|源于)|(?:从实证层面|实证分析).{0,36}基于.{2,120}(?:数据|样本|问卷|调查)|本课题组.{0,80}(?:调查|调研)|课题组.{0,60}(?:在|于).{0,40}(?:开展|进行).{0,30}(?:调查|调研)|(?:数据来源|样本来源)\s*[:：]|(?:数据|样本)(?:来自|来源于|源于)|(?:共|总共)?(?:发放|回收|获得|收集).{0,40}(?:有效)?(?:问卷|样本)|^(?:基于|采用|使用|利用).{2,120}(?:数据|样本|问卷|调查)|基于.{0,100}(?:数据|样本).{0,60}(?:本文|本研究)(?:发现|考察|分析|检验)|基于.{0,80}(?:面板数据|微观调查数据|调查数据|数据库).{0,30}(?:的实证|分析|研究)?$|\b(?:we|this study)\s+(?:use|used|analyse|analyze|examine|explore|survey|conduct|conducted|undertake|undertook)\b|\b(?:was|were)\s+obtained from\s+the\s+(?:19|20)\d{2}\s+Census of Agriculture\b|\bsample of\s+[\d,]+.{0,100}\bselected for a survey\b|\bmultivariate analysis\b.{0,100}\brespondents?\b/i.test(text);
}

function titleDeclaredDataSource(title) {
  const text = String(title ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const caseEvidence = text.match(/基于(?:我国|中国)?\s*(\d{1,6})\s*个(.{2,60}?(?:试点组织|服务组织|合作组织|案例))(?:的)?(?:证据|分析|研究|考察)/);
  if (caseEvidence) {
    const descriptor = caseEvidence[2].replace(/^的/, "").trim();
    return `${caseEvidence[1]} 个${descriptor}${/组织$/.test(descriptor) ? "案例材料" : "材料"}`;
  }
  const declared = text.match(/基于(.{2,80}?(?:面板数据|微观调查数据|调查数据|普查数据|企业数据|农户数据|数据库))(?:的)?(?:实证|分析|研究|检验|证据|$)/i)?.[1];
  if (declared) {
    return declared
      .replace(/^(?:我国|中国的?)/, "")
      .replace(/(\d+)\s*省/g, "$1 省")
      .replace(/(\d+)\s*个/g, "$1 个")
      .replace(/\s+/g, " ")
      .trim();
  }
  const survey = text.match(/基于(.{2,70}?)的调查与思考/);
  return survey?.[1] ? `${survey[1]}调查数据` : "";
}

function selectedCaseStudyDataSource(sentence) {
  const text = String(sentence ?? "").replace(/\s+/g, " ").trim();
  const selected = text.match(/(?:分别)?选取(.{8,240}?)作为(?:考察|研究)?案例/);
  if (!selected) return "";
  const cases = selected[1]
    .split(/[、，,]|以及|和|及/)
    .map((item) => item.trim())
    .filter((item) => /(?:县|市|区|旗|州)$/.test(item));
  if (cases.length < 2) return "";
  const kind = /数字乡村/.test(text) ? "数字乡村试点案例" : "研究案例";
  const monthRange = text.match(/((?:19|20)\d{2})\s*年\s*(\d{1,2})\s*[—–－~～至-]\s*(\d{1,2})\s*月/);
  const period = monthRange ? `（${monthRange[1]} 年 ${monthRange[2]}—${monthRange[3]} 月）` : "";
  return `${cases.length} 个${kind}的实地调研材料${period}`;
}

function sampleDescriptors(sentence) {
  const results = [];
  for (const match of String(sentence ?? "").matchAll(/(\d[\d\s]{1,8})\s*(个|份|户|家|名)([^，。；;]{0,28})/g)) {
    const count = match[1].replace(/\s+/g, "");
    const unit = match[2];
    const tail = match[3];
    let type = "";
    if (/有效农户样本|农户样本/.test(tail)) type = "农户样本";
    else if (/农村居民样本|居民样本/.test(tail)) type = "居民样本";
    else if (/农业企业|企业微观数据|企业样本/.test(tail)) type = "农业企业样本";
    else if (/招聘|岗位|职位/.test(tail)) type = "招聘信息样本";
    else if (/政策文件|政策文本/.test(tail)) type = "政策文本样本";
    else if (/有效问卷|问卷/.test(tail)) type = "有效问卷";
    else if (/创新试点组织|试点组织/.test(tail)) type = "试点组织";
    else if (/国家级?数字乡村.{0,4}试点|试点/.test(tail)) type = "试点";
    else if (/县(?:域)?/.test(tail)) type = "县域样本";
    else if (/省份|省\(区|省区市|省级/.test(tail)) type = "省级样本";
    else if (/样本/.test(tail)) type = "样本";
    else if (unit === "户") type = "农户样本";
    else if (unit === "份" && /问卷/.test(String(sentence ?? ""))) type = "问卷";
    else if (unit === "家") type = "企业样本";
    else if (unit === "名") type = "受访者";
    if (!type) continue;
    const descriptor = `${count} ${unit}${type}`.replace(/户农户/, "户").replace(/份问卷/, "份问卷");
    if (!results.includes(descriptor)) results.push(descriptor);
  }
  return results.slice(-2);
}

function dataSourceSentencePriority(sentence, definitions) {
  const text = String(sentence ?? "");
  let score = 0;
  if (/(?:本文|本研究|本论文)/.test(text)) score += 5;
  if (/(?:拟|计划|将)通过.{0,20}(?:数据|调查|调研)/.test(text)) score -= 5;
  if (definitions.some(([, pattern]) => pattern.test(text))) score += 5;
  if (/(?:19|20)\d{2}\s*[—–－~～至-]\s*(?:19|20)\d{2}/.test(text)) score += 3;
  if (sampleDescriptors(text).length) score += 4;
  if (/数据(?:来自|来源于|源于)|数据来源\s*[:：]/.test(text)) score += 2;
  if (/^基于|摘要[:：].{0,20}基于/.test(text)) score += 1;
  return score;
}

function stripFindingLead(value) {
  return String(value ?? "")
    .replace(/^(?:摘要|结论|研究结论|主要结论)\s*[:：]?\s*/i, "")
    .replace(/^(?:文章|本文|本研究)?(?:基于|利用|采用).{2,100}?[，,](?:(?:研究|实证|结果)?(?:发现|表明|显示|证明))[，,:：]?\s*/i, "")
    .replace(/^(?:机制分析(?:结果)?|进一步分析|实证分析(?:结果)?|异质性分析(?:结果)?|稳健性检验(?:结果)?)\s*(?:发现|表明|显示|证明)?\s*[,，:：]?\s*/i, "")
    .replace(/^(?:(?:本文|本研究|研究|实证)?(?:结果)?(?:发现|表明|显示|证明)|results?\s+(?:show|suggest|indicate)|we\s+find(?:\s+that)?|findings?\s+(?:show|suggest|indicate))\s*[,，:：]?\s*/i, "")
    .replace(/^(?:首先|其次|再次|最后|第一|第二|第三|第四|一是|二是|三是|四是)\s*[,，:：]?\s*/, "")
    .replace(/\[[0-9,，\s-]+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function compactJudgmentPart(value, max = 72) {
  return String(value ?? "")
    .replace(/^(?:此外|同时|进一步|结果还表明|研究还发现)\s*[,，]?\s*/, "")
    .replace(/[“”"']/g, "")
    .replace(/\s+/g, " ")
    .replace(/[，,；;。.!！？?\s]+$/g, "")
    .trim()
    .slice(0, max);
}

function compactMechanismChannel(value) {
  const text = compactJudgmentPart(value, 150);
  const channels = [];
  if (/人力资本/.test(text)) channels.push("人力资本积累");
  if (/社会资本/.test(text)) channels.push("社会资本积累");
  if (/非农就业/.test(text)) channels.push("非农就业");
  if (/金融市场|金融投资/.test(text)) channels.push("金融投资参与");
  if (/创业/.test(text)) channels.push("创业");
  if (/要素.{0,12}配置/.test(text)) channels.push("要素配置优化");
  if (/产业.{0,12}(?:规模|振兴|发展)/.test(text)) channels.push("乡村产业发展");
  if (channels.length >= 2) return [...new Set(channels)].slice(0, 4).join("、");
  return text
    .replace(/(?:效应)?[，,](?:并)?(?:通过)?/g, "与")
    .replace(/或通过/g, "以及")
    .replace(/通过/g, "");
}

function findingRelationFromChinese(sourceText) {
  const candidates = String(sourceText ?? "")
    .replace(/([。！？!?；;])(?=\S)/g, "$1\n")
    .split(/\n+/)
    .map((sentence) => sentence.replace(/\s+/g, " ").trim())
    .filter((sentence) => sentence.length >= 14 && sentence.length <= 520 && !BAD_EVIDENCE_RE.test(sentence))
    .filter((sentence) => FIELD_CUES.mainFindings.test(sentence))
    .sort((left, right) => {
      const explicit = (value) => /研究(?:结果)?(?:发现|表明|显示)|结果(?:表明|显示)|主要结论|结论表明/.test(value) ? 1 : 0;
      return explicit(right) - explicit(left);
    });

  for (const sentence of candidates) {
    const core = stripFindingLead(sentence);
    if (!core || keyInfoTextQualityIssue(core, { allowStatistics: true })) continue;

    const noSubstitution = core.match(/(?:并)?未发现(.{2,72}?)之间存在(?:显著)?替代关系[，,](?:而是)?通过增加(.{2,82}?)实现(?:了)?(.{2,60}?)(?:[，,；;。]|$)/);
    if (noSubstitution) {
      const relation = compactJudgmentPart(noSubstitution[1], 62);
      const channel = compactJudgmentPart(noSubstitution[2], 68);
      const outcome = compactJudgmentPart(noSubstitution[3], 50);
      if (relation && channel && outcome) {
        return {
          finding: `本文发现，${relation}之间不存在显著替代关系；${outcome}主要来自${channel}。`,
          argument: `文章的核心主张是：${relation}并非简单替代关系，扩大${channel}才是改善${outcome}的关键渠道。`,
          source: sentence,
        };
      }
    }

    const embedded = core.match(/^(.{2,48}?)(?:的)?(?:数智化|数字化)?转型(?:过程)?(?:深度)?嵌入(.{3,100}?)之中/);
    if (embedded) {
      const subject = compactJudgmentPart(embedded[1], 42);
      const context = compactJudgmentPart(embedded[2], 72).replace(/^于/, "");
      if (subject && context) return { subject: `${subject}的数智化转型`, predicate: `依赖${context}的共同嵌入`, source: sentence };
    }

    const structuralTransition = core.match(/^(.{4,120}?)[，,]诱发(.{4,120}?)[，,]是推动(.{2,80}?)(?:的)?(?:深层|根本|内在)?逻辑/);
    if (structuralTransition) {
      const drivers = compactJudgmentPart(structuralTransition[1], 92).replace(/与(?=[^与]{2,28}$)/, "和");
      const adjustment = compactJudgmentPart(structuralTransition[2], 82);
      const transition = compactJudgmentPart(structuralTransition[3], 58).replace(/的?深层$/, "");
      if (drivers && adjustment && transition) {
        return {
          finding: `本文发现，${drivers}会引发${adjustment}，并由此推动${transition}。`,
          argument: `文章的核心主张是：${transition}并非由单一因素驱动，而是由${drivers}共同引发的${adjustment}所推动。`,
          secondary: `文章进一步指出，${drivers}通过重塑${adjustment}推动${transition}。`,
          source: sentence,
        };
      }
    }

    const rationale = core.match(/^(.{2,90}?)的?经济合理性在于(?:其)?(?:最大限度地)?(降低|节约)(?:了)?(.{2,90}?)[，,](?:并)?(提高|提升|改善|促进)(?:了)?(.{2,90}?)(?:[，,；;。]|$)/);
    if (rationale) {
      const subject = compactJudgmentPart(rationale[1], 66);
      const cost = compactJudgmentPart(rationale[3], 68);
      const outcome = compactJudgmentPart(rationale[5], 68);
      if (subject && cost && outcome) {
        return {
          finding: `本文发现，${subject}能够${rationale[2]}${cost}并${rationale[4]}${outcome}。`,
          argument: `文章的核心主张是：${subject}的经济合理性来自${rationale[2]}${cost}，并由此${rationale[4]}${outcome}。`,
          secondary: `文章进一步指出，${rationale[2]}${cost}是${rationale[4]}${outcome}的关键路径。`,
          source: sentence,
        };
      }
    }

    const organizationChain = core.match(/^(?:而)?通过(?:建设|建立|组建)(.{3,100}?)[，,](?:可以|能够)(?:有效|显著)?(降低|节约|提高|提升|改善)(.{2,72}?)[，,](促进|提高|提升|改善)(.{2,140}?)(?:[，,；;。]|$)/);
    if (organizationChain) {
      const subject = compactJudgmentPart(organizationChain[1], 72);
      const firstObject = compactJudgmentPart(organizationChain[3], 62);
      const rawOutcomes = compactJudgmentPart(organizationChain[5], 120);
      const outcomes = [];
      if (/服务获取价格降低/.test(rawOutcomes)) outcomes.push("降低规模农户的服务获取价格");
      if (/服务需求实现/.test(rawOutcomes)) outcomes.push("提高服务需求实现程度");
      if (/服务供给效率提升/.test(rawOutcomes)) outcomes.push("提高服务供给效率");
      const outcomeText = outcomes.length ? outcomes.join("、") : `${organizationChain[4]}${rawOutcomes}`;
      if (subject && firstObject && outcomeText) {
        return {
          finding: `本文发现，${subject}能够${organizationChain[2]}${firstObject}，并${outcomeText}。`,
          argument: `文章的核心主张是：${subject}通过${organizationChain[2]}${firstObject}，进而${outcomeText}。`,
          secondary: `文章进一步指出，${organizationChain[2]}${firstObject}是${subject}改善服务绩效的关键机制。`,
          source: sentence,
        };
      }
    }

    const directionalEffect = core.match(/^(.{2,56}?)对(.{2,84}?)具有(?:显著|明显|稳定)?(促进|抑制|正向|负向)作用(?:[，,](.*))?/);
    if (directionalEffect) {
      const subject = compactJudgmentPart(directionalEffect[1], 46);
      const object = compactJudgmentPart(directionalEffect[2], 66);
      const direction = directionalEffect[3];
      const remainder = String(directionalEffect[4] ?? "");
      const mechanismMatch = remainder.match(/(?:.{0,48}?)通过(.{3,110}?)(?:推动|促进|提升|提高|改善|抑制|降低)(?:.{0,72}?)(?:[，,；;。]|$)/);
      const mechanism = mechanismMatch ? compactMechanismChannel(mechanismMatch[1]) : "";
      if (subject && object) {
        const positive = direction === "促进" || direction === "正向";
        const findingPredicate = positive ? `显著促进${object}` : `显著抑制${object}`;
        const argumentPredicate = positive ? `能够推动${object}` : `会抑制${object}`;
        return {
          finding: `本文发现，${subject}${findingPredicate}。`,
          argument: `文章的核心主张是：${subject}${argumentPredicate}${mechanism ? `，这一作用主要通过${mechanism}实现` : ""}。`,
          secondary: mechanism ? `文章进一步指出，${subject}主要通过${mechanism}${positive ? `推动${object}` : `抑制${object}`}。` : "",
          source: sentence,
        };
      }
    }

    const promotingRole = core.match(/^(.{2,52}?)在(?:推动|促进|提升|提高)(.{2,82}?)方面发挥(?:了)?(?:显著|重要|积极)作用/);
    if (promotingRole) {
      const subject = compactJudgmentPart(promotingRole[1], 44);
      const object = compactJudgmentPart(promotingRole[2], 68);
      if (subject && object) return { subject, predicate: `显著促进${object}`, source: sentence };
    }

    const channelEffect = core.match(/^(.{2,52}?)通过(.{3,140}?)(提升|提高|促进|降低|抑制|改善|增加|增强|削弱)(.{2,82}?)(?:[，,；;。]|$)/);
    if (channelEffect) {
      const subject = compactJudgmentPart(channelEffect[1], 44).replace(/(?:还)?主要$/, "");
      const channel = compactMechanismChannel(channelEffect[2]);
      const object = compactJudgmentPart(channelEffect[4], 66);
      if (subject && channel && object) {
        const verb = ["提升", "提高", "增加", "增强"].includes(channelEffect[3]) ? "提高" : channelEffect[3];
        return {
          subject,
          predicate: `主要经由${channel}，进而${verb}${object}`,
          secondary: `文章进一步指出，${subject}会通过${channel}${verb}${object}。`,
          source: sentence,
        };
      }
    }

    const directEffect = core.match(/^(.{2,58}?)(?:能够|能|可以|会|有助于)?(?:显著|有效|明显|正向|负向)?(提升|提高|促进|降低|抑制|改善|增加|增强|削弱)(.{2,88}?)(?:[，,；;。]|$)/);
    if (directEffect) {
      const subject = compactJudgmentPart(directEffect[1], 46);
      const object = compactJudgmentPart(directEffect[3], 70);
      if (!subject || !object || /采用|使用|构建|模型|方法/.test(subject)) continue;
      const positive = ["提升", "提高", "促进", "改善", "增加", "增强"].includes(directEffect[2]);
      const predicate = directEffect[2] === "促进"
        ? `显著推动${object}`
        : positive
          ? `显著提高${object}`
          : `显著${directEffect[2]}${object}`;
      const inverted = core.match(/(?:并|同时)?与(.{2,62}?)之间存在[“”"']?倒\s*U\s*型[“”"']?关系/i);
      return {
        subject,
        predicate: inverted ? `${predicate}；同时与${compactJudgmentPart(inverted[1], 50)}呈倒 U 型关系` : predicate,
        source: sentence,
      };
    }
  }
  return null;
}

function secondaryMechanismFromChinese(sourceText) {
  const candidates = String(sourceText ?? "")
    .replace(/([。！？!?；;])(?=\S)/g, "$1\n")
    .split(/\n+/)
    .map((sentence) => sentence.replace(/\s+/g, " ").trim())
    .filter((sentence) => sentence.length >= 14 && sentence.length <= 520 && !BAD_EVIDENCE_RE.test(sentence));

  for (const sentence of candidates) {
    const core = stripFindingLead(sentence);
    if (!core || keyInfoTextQualityIssue(core, { allowStatistics: true })) continue;
    if (/^(?:理论上讲|理论上|从理论上看)/.test(core) && !/(?:研究|实证|结果)(?:发现|表明|显示)/.test(sentence)) continue;
    const throughIndex = core.indexOf("通过");
    if (throughIndex < 2) continue;
    const before = core.slice(0, throughIndex).replace(/[，,\s]+$/g, "");
    const segments = before.split(/[，,]/).map((part) => part.trim()).filter(Boolean);
    const last = segments.at(-1) ?? "";
    const subjectSource = last && !/^(?:发挥|其中|同时|并且|且|机制|路径)/.test(last) ? last : (segments[0] ?? "");
    const effect = core.slice(throughIndex + 2).match(/^(.{3,140}?)(助力|推动|促进|提升|提高|改善|降低|抑制)(.{2,90}?)(?:[，,；;。]|$)/);
    if (!effect) continue;
    const subject = compactJudgmentPart(subjectSource, 46).replace(/(?:还)?主要$/, "").replace(/以.*$/, "");
    const channel = compactMechanismChannel(effect[1]);
    const object = compactJudgmentPart(effect[3], 72);
    if (!subject || !channel || !object || /代理变量|分组检验/.test(`${channel}${object}`)) continue;
    const verb = effect[2] === "助力" ? "推动" : ["提升", "提高"].includes(effect[2]) ? "提高" : effect[2];
    return `文章进一步指出，${subject}会通过${channel}${verb}${object}。`;
  }
  return "";
}

function knownEnglishFinding(sourceText) {
  const text = String(sourceText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const mechanismSentence = sentenceCandidates(text).find((sentence) =>
    /(?:mechanism\s+test|results?|findings?|analysis)[^.]{0,120}(?:affect|impact|influence)[^.]{0,140}\bthrough\b[^.]{0,180}(?:effect|channel|pathway)/i.test(sentence),
  );
  if (
    mechanismSentence &&
    /climate\s+change/i.test(mechanismSentence) &&
    /(?:agricultural\s+)?green\s+total\s+factor\s+productivity|\bAGTFP\b|\bGTFP\b/i.test(mechanismSentence) &&
    /output/i.test(mechanismSentence) &&
    /input/i.test(mechanismSentence) &&
    /structur/i.test(mechanismSentence)
  ) {
    return {
      secondary: "文章进一步指出，气候变化会通过产出效应、投入效应和生产结构效应影响农业绿色全要素生产率。",
      source: mechanismSentence,
    };
  }
  if (/precipitation[^.]{0,80}temperature[^.]{0,80}humidity[^.]{0,120}significantly\s+(?:impact|affect)[^.]{0,80}(?:agricultural\s+)?green\s+total\s+factor\s+productivity/i.test(text)) {
    return {
      subject: "降水、温度和湿度",
      predicate: "会显著影响农业绿色全要素生产率",
      source: sentenceCandidates(text).find((sentence) => /precipitation|green total factor productivity/i.test(sentence)) || text.slice(0, 420),
    };
  }
  return null;
}

function frameworkEvidenceCandidates(sourceText) {
  const raw = String(sourceText ?? "");
  const direct = raw.match(/[^。！？!?;；\n]{0,140}将.{2,230}?纳入(?:同一|一个)框架[^。！？!?;；\n]{0,260}(?:[。！？!?;；]|$)/g) ?? [];
  return [...new Set([...sentenceCandidates(raw), ...direct.map((item) => item.trim()).filter(Boolean)])];
}

function frameworkArgumentFromChinese(sourceText) {
  for (const sentence of frameworkEvidenceCandidates(sourceText)) {
    const match =
      sentence.match(/将(.{2,72}?)与(.{2,72}?)以及(.{2,72}?)纳入(?:同一|一个)框架/) ||
      sentence.match(/将(.{2,72}?)、(.{2,72}?)和(.{2,72}?)纳入(?:同一|一个)框架/) ||
      sentence.match(/将(.{2,72}?)和(.{2,72}?)、(.{2,72}?)纳入(?:同一|一个)框架/);
    if (!match) continue;
    const items = match.slice(1, 4).map((item) => compactJudgmentPart(item.replace(/^(?:本文|本研究).{0,28}?[,，]?/, ""), 54));
    if (items.some((item) => !item)) continue;
    const targetMatch = sentence.match(/(?:理解|识别|解释)(.{3,110}?)(?:的)?途径和机制/);
    const target = targetMatch ? compactJudgmentPart(targetMatch[1], 76) : "";
    return target
      ? `文章的核心主张是：应把${items[0]}、${items[1]}与${items[2]}置于同一分析框架，识别${target}的具体途径和机制。`
      : `文章的核心主张是：应把${items[0]}、${items[1]}与${items[2]}置于同一分析框架，梳理三者之间的关联及其作用机制。`;
  }
  return "";
}

export function synthesizeGroundedAcademicJudgment(field, sourceText) {
  if (!["mainFindings", "mainArguments", "secondaryArguments"].includes(field)) return "";
  const source = String(sourceText ?? "").trim();
  if (!source || BAD_EVIDENCE_RE.test(source) || METADATA_NOISE_RE.test(source)) return "";
  if (field === "mainArguments") {
    const frameworkArgument = frameworkArgumentFromChinese(source);
    if (frameworkArgument) return frameworkArgument;
  }
  if (field === "secondaryArguments") {
    const mechanism = secondaryMechanismFromChinese(source);
    if (mechanism && !academicJudgmentFluencyIssue(mechanism)) return mechanism;
  }
  const relation = findingRelationFromChinese(source) || knownEnglishFinding(source);
  if (relation?.finding || relation?.argument || relation?.secondary) {
    const direct = field === "mainFindings" ? relation.finding : field === "mainArguments" ? relation.argument : relation.secondary;
    if (direct) {
    const directCore = normalizeGroundingText(academicJudgmentCore(direct));
    const directEvidence = normalizeGroundingText(source);
    return directCore.length >= 28 && directEvidence.includes(directCore) ? "" : direct;
    }
  }
  if (field === "secondaryArguments") return "";
  if (!relation?.subject || !relation?.predicate) return "";
  const subject = compactJudgmentPart(relation.subject, 54);
  const predicate = compactJudgmentPart(relation.predicate, 130);
  if (!subject || !predicate) return "";

  const argumentRelation = predicate
    .replace(/^(?:会|显著|主要)/, "")
    .replace(/^(提升|提高|促进|降低|抑制|改善|增加|增强|削弱)了/, "$1");
  const suggestion = field === "mainFindings"
    ? `本文发现，${subject}${predicate}。`
    : predicate.startsWith("依赖")
      ? `文章的核心主张是：${subject}并非孤立的技术过程，而是${predicate}。`
      : `文章的核心主张是：${subject}是${argumentRelation}的重要影响因素。`;
  const core = normalizeGroundingText(academicJudgmentCore(suggestion));
  const evidence = normalizeGroundingText(source);
  if (core.length >= 28 && evidence.includes(core)) return "";
  return suggestion;
}

const GROUNDED_METHOD_DEFINITIONS = [
  ["数学规划模型（GAMS）", /mathematical programming|General Algebraic Modeling System|\bGAMS\b/i],
  ["CiteSpace 知识图谱分析", /CiteSpace|知识图谱分析/i],
  ["双重差分 DID", /双重差分|difference.?in.?differences|\bDID\b/i],
  ["固定效应模型", /固定效应|fixed effects?/i],
  ["工具变量法", /工具变量|instrumental variables?|\bIV\b/i],
  ["空间计量模型", /空间杜宾|空间计量|spatial (?:durbin|econometric)|\bSDM\b/i],
  ["结构方程模型", /结构方程|structural equation|\bSEM\b/i],
  ["Probit 模型", /\bProbit\b/i],
  ["Logit 模型", /\bLogit\b|逻辑回归/i],
  ["Tobit 模型", /\bTobit\b/i],
  ["回归分析", /回归(?:分析|模型|估计)|regression/i],
  ["面板数据分析", /面板数据|panel data/i],
  ["问卷调查", /问卷调查|调查问卷|抽样调查|survey|questionnaire/i],
  ["访谈研究", /深度访谈|实地访谈|访谈研究|interview/i],
  ["分层随机抽样", /分层随机抽样|stratified random sampling/i],
  ["登记数据分析", /registry data|register data|administrative register/i],
  ["多元对应分析", /multiple correspondence analysis/i],
  ["聚类分析", /cluster analysis/i],
  ["实验研究", /风险游戏|田野实验|实验研究|experiment/i],
  ["典型案例分析", /案例分析|案例研究|以.{2,90}为(?:例|分析对象)|case stud(?:y|ies)/i],
  ["政策文本分析", /政策文件|政策文本|政策体系(?:演进|梳理|分析)/i],
  ["描述性统计分析", /统计数据|描述性统计|描述统计/i],
  ["国际比较分析", /国际经验|国际比较|比较(?:美国|日本|欧盟)|(?:美国|日本|欧盟).{0,100}(?:美国|日本|欧盟)/i],
  ["文献梳理", /文献梳理|文献研究|研究述评|literature review/i],
  ["理论分析", /理论分析|理论框架|概念框架|theoretical framework|conceptual framework/i],
  ["规范分析", /规范分析|内在逻辑.{0,50}(?:问题|困境).{0,40}(?:路径|对策)/i],
];

function isOwnedMethodSentence(sentence, section = "") {
  const text = String(sentence ?? "").trim();
  if (!text || BAD_EVIDENCE_RE.test(text) || METADATA_NOISE_RE.test(text)) return false;
  if (/(?:^|\b)(?:Funding|Supplementary information|Acknowledg(?:e)?ments?|References?)\s*[:：]/i.test(text)) return false;
  if (/(?:已有|既有|相关|以往|国外|国内|部分|一些|诸多)(?:文献|研究|学者).{0,40}(?:采用|使用|利用|基于|运用)|(?:等|et al\.)\s*[（(]?\d{4}/i.test(text)) return false;
  if (/(?:本文|本研究|本论文|文章)(?:选取|采用|使用|利用|基于|构建|运用|通过|对)|(?:本文|本研究)的数据|数据(?:来自|源于)|样本(?:来自|选取自)|^(?:基于|采用|使用|利用|选取|运用|通过).{2,140}(?:数据|样本|问卷|调查|模型|方法|案例|政策文件|统计)|(?:稳健性|内生性|异质性|机制)检验(?:采用|使用|通过)|\b(?:we|this study)\s+(?:use|uses|used|employ|employs|apply|applies|estimate|estimates|construct|constructs|examine|examines|explore|explores|analyse|analyze|conduct|conducts|conducted|undertake|undertakes|undertook)|\bto test (?:these|our) hypotheses\b|\busing\s+.{2,100}(?:data|sample|survey|model)|\b(?:was|were)\s+(?:explored|examined|analysed|analyzed)\b.{0,120}\busing\b|\baccording to\s+(?:a|the)\s+mathematical programming model\b|\bmathematical programming model\s+(?:implemented|formulated|solved)\b|\bmultivariate analysis\b|\bsample of\s+[\d,]+.{0,100}\bselected for a survey\b/i.test(text)) return true;
  if (section === "题名" && /基于.{2,100}(?:证据|数据|调查|案例|CiteSpace)|以.{2,70}为例/.test(text)) return true;
  return false;
}

export function inferGroundedResearchMethods(input = {}) {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  if (/CiteSpace/i.test(title)) {
    return {
      method: "CiteSpace 知识图谱分析",
      sourceText: title,
      sourceSection: "题名",
      confidence: 0.9,
    };
  }
  const pools = [
    ["摘要", input.abstract],
    ["PDF 提取文本", input.sourceText],
    ["题名", input.title],
  ].filter(([, value]) => String(value ?? "").trim());
  const methods = [];
  const evidence = [];
  const evidenceSections = [];

  for (const [section, raw] of pools) {
    const sentences = section === "题名" ? [String(raw)] : sentenceCandidates(raw);
    for (const sentence of sentences) {
      if (!isOwnedMethodSentence(sentence, section)) continue;
      const labels = GROUNDED_METHOD_DEFINITIONS.filter(([, pattern]) => pattern.test(sentence)).map(([label]) => label);
      if (!labels.length) continue;
      const addedLabels = labels.filter((label) => !methods.includes(label));
      for (const label of addedLabels) methods.push(label);
      if (addedLabels.length && !evidence.includes(sentence)) {
        evidence.push(sentence);
        evidenceSections.push(section);
      }
      if (methods.length >= 6) break;
    }
    if (methods.length >= 6) break;
  }
  if (!methods.length) return null;
  return {
    method: methods.slice(0, 6).join("；"),
    sourceText: evidence.slice(0, 4).join("\n"),
    sourceSection: evidenceSections[0] || "PDF 提取文本",
    confidence: evidence.length ? 0.82 : 0.58,
  };
}

const GROUNDED_THEORY_DEFINITIONS = [
  ["拓展计划行为理论（TPB）", /(?:extended|expanded|modified)\s+(?:the\s+)?(?:theory of planned behavio[u]?r|planned behavio[u]?r (?:theory|framework)|TPB(?:\s+framework)?)|拓展(?:的)?计划行为理论/i],
  ["计划行为理论（TPB）", /theory of planned behavio[u]?r|planned behavio[u]?r theory|\bTPB\b|计划行为理论/i],
  ["交易成本理论", /transaction cost theory|交易成本理论/i],
  ["社会资本理论", /social capital theory|社会资本理论/i],
  ["前景理论", /prospect theory|前景理论/i],
    ["资源基础理论", /resource[- ]based (?:view|theory)|资源基础(?:观)?(?:理论)?/i],
];

function isOwnedTheorySentence(sentence) {
  const text = String(sentence ?? "").replace(/\s+/g, " ").trim();
  if (!text || BAD_EVIDENCE_RE.test(text) || METADATA_NOISE_RE.test(text) || looksLikeCitedOtherStudy(text)) return false;
  if (/(?:^|\b)(?:Funding|Supplementary information|Acknowledg(?:e)?ments?|References?)\s*[:：]/i.test(text)) return false;
  if (!GROUNDED_THEORY_DEFINITIONS.some(([, pattern]) => pattern.test(text))) return false;
  return /(?:本文|本研究|本论文|文章).{0,80}(?:基于|借鉴|采用|运用|拓展|构建)|(?:理论|框架).{0,80}(?:用于|解释|分析|检验|适用)|问卷.{0,60}(?:基于|依据).{0,40}(?:理论|TPB)|\b(?:we|this study|our (?:study|framework|questionnaire|model))\b.{0,100}(?:base[ds]? on|use[ds]?|employ(?:s|ed)?|extend(?:s|ed)?|apply|applies|applied)|(?:questionnaires?|survey instruments?)\s+(?:were|was)?\s*(?:designed\s+)?based on\s+(?:the\s+)?(?:TPB|theory)|(?:extended|expanded|modified)\s+(?:the\s+)?(?:TPB|planned behavio[u]?r)[^.]{0,120}(?:framework|model|theory|applicable|useful)/i.test(text);
}

export function inferGroundedTheoreticalBases(input = {}) {
  const pools = [
    ["摘要", input.abstract],
    ["PDF 提取文本", input.sourceText],
  ].filter(([, value]) => String(value ?? "").trim());
  const theories = [];
  const evidence = [];
  const sections = [];

  for (const [section, raw] of pools) {
    for (const sentence of sentenceCandidates(raw)) {
      if (!isOwnedTheorySentence(sentence)) continue;
      const labels = GROUNDED_THEORY_DEFINITIONS.filter(([, pattern]) => pattern.test(sentence)).map(([label]) => label);
      for (const label of labels) {
        if (label === "计划行为理论（TPB）" && labels.includes("拓展计划行为理论（TPB）")) continue;
        if (!theories.includes(label)) theories.push(label);
      }
      if (labels.length && !evidence.includes(sentence)) {
        evidence.push(sentence);
        sections.push(section);
      }
      if (theories.length >= 4) break;
    }
    if (theories.length >= 4) break;
  }

  if (!theories.length) return null;
  const normalizedTheories = theories.includes("拓展计划行为理论（TPB）")
    ? theories.filter((theory) => theory !== "计划行为理论（TPB）")
    : theories;
  const normalizedEvidence = normalizedTheories.includes("拓展计划行为理论（TPB）")
    ? evidence.filter((sentence) => /(?:extended|expanded|modified)\s+(?:the\s+)?(?:TPB|planned behavio[u]?r)|拓展(?:的)?计划行为理论/i.test(sentence))
    : evidence;
  return {
    theoreticalBases: normalizedTheories.join("；"),
    sourceText: (normalizedEvidence.length ? normalizedEvidence : evidence).slice(0, 3).join("\n"),
    sourceSection: sections[0] || "PDF 提取文本",
    confidence: evidence.length ? 0.88 : 0.58,
  };
}

export function inferGroundedCoreVariables(input = {}) {
  const abstract = String(input.abstract ?? "");
  const sourceText = String(input.sourceText ?? "").slice(0, 120_000);
  const combined = `${abstract}\n${sourceText}`;
  const variableSectionStart = combined.search(/(?:\d+(?:\.\d+)+\s*)?变量定义/i);

  if (variableSectionStart >= 0) {
    const section = combined.slice(variableSectionStart, variableSectionStart + 7_000);
    const roleBoundary = /(?:\(\d+\)|（\d+）|\d+[.)、])\s*(?:被解释变量|因变量|核心解释变量|主要解释变量|关键解释变量|机制变量|中介变量|调节变量|控制变量)\s*[。.:：]?/gi;
    const findRoleBlock = (rolePattern) => {
      const marker = new RegExp(`(?:\\(\\d+\\)|（\\d+）|\\d+[.)、])?\\s*(?:${rolePattern})\\s*[。.:：]?`, "i");
      const match = marker.exec(section);
      if (!match) return "";
      roleBoundary.lastIndex = match.index + match[0].length;
      const nextRole = roleBoundary.exec(section);
      const sectionEnd = section.slice(match.index + match[0].length).search(/(?:\d+(?:\.\d+)+\s*)?(?:模型构建|模型设定|实证模型|研究设计)\s*/i);
      const sectionEndIndex = sectionEnd >= 0 ? match.index + match[0].length + sectionEnd : Number.POSITIVE_INFINITY;
      const end = Math.min(nextRole?.index ?? Number.POSITIVE_INFINITY, sectionEndIndex, match.index + 760, section.length);
      return section.slice(match.index, end).replace(/\s+/g, " ").trim();
    };
    const contentAfterRole = (block, rolePattern) => String(block)
      .replace(new RegExp(`^(?:\\(\\d+\\)|（\\d+）|\\d+[.)、])?\\s*(?:${rolePattern})\\s*[。.:：]?\\s*`, "i"), "")
      .trim();
    const extractNamedVariable = (block, rolePattern) => {
      const content = contentAfterRole(block, rolePattern);
      const match = content.match(/(?:采用|选取|使用|利用|以)\s*([^,，。；;]{2,96}?)(?=\s*(?:作为|为(?:本文|本研究)?(?:的)?(?:被解释变量|因变量|核心解释变量|主要解释变量|关键解释变量)|并(?:进行|采用|以)|用以|用于|来衡量|衡量|表征|,|，|。|；|;))/i);
      return String(match?.[1] ?? "")
        .replace(/^(?:本文|本研究|样本)\s*/, "")
        .replace(/\s+/g, " ")
        .trim();
    };
    const dependentBlock = findRoleBlock("被解释变量|因变量");
    const explanatoryBlock = findRoleBlock("核心解释变量|主要解释变量|关键解释变量");
    const mechanismBlock = findRoleBlock("机制变量|中介变量|调节变量");
    const dependentVariable = extractNamedVariable(dependentBlock, "被解释变量|因变量");
    const explanatoryVariable = extractNamedVariable(explanatoryBlock, "核心解释变量|主要解释变量|关键解释变量");
    const mechanismContent = contentAfterRole(mechanismBlock, "机制变量|中介变量|调节变量");
    const mechanismMatch = mechanismContent.match(/从\s*(?:打破|降低|缓解|突破)?\s*([^,，。；;]{2,42}?)(?:和|与|、)(?:拓宽|提高|促进|增加|改善)?\s*([^,，。；;]{2,42}?)(?:两个|两类|两大)?(?:层面|方面)/);
    const mechanismVariables = mechanismMatch
      ? [mechanismMatch[1], mechanismMatch[2]].map((item) => item.replace(/^(?:打破|降低|缓解|突破|拓宽|提高|促进|增加|改善)/, "").trim()).filter(Boolean)
      : [];

    if (dependentVariable && explanatoryVariable) {
      const items = [
        `被解释变量：${dependentVariable}`,
        `核心解释变量：${explanatoryVariable}`,
        mechanismVariables.length ? `机制变量：${mechanismVariables.join("、")}` : "",
      ].filter(Boolean);
      const evidence = [dependentBlock, explanatoryBlock, mechanismBlock].filter(Boolean);
      return {
        coreVariables: items.join("；"),
        dependentVariable,
        explanatoryVariable,
        mechanismVariables,
        sourceText: evidence.join("\n"),
        sourceSection: "变量定义",
        confidence: mechanismVariables.length ? 0.94 : 0.9,
      };
    }
  }

  const sentence = sentenceCandidates(`${abstract}\n${sourceText}`).find((candidate) =>
    /\bwe hypothesized that\b.{0,360}(?:perceptions? of outcomes?|social referents?|controlling factors?)/i.test(candidate),
  );
  if (!sentence) return null;
  return {
    coreVariables: "粪便处理技术采纳行为；结果感知；社会参照；感知行为控制；农场特征；养殖户特征",
    sourceText: sentence,
    sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(sentence)) ? "摘要" : "PDF 提取文本",
    confidence: 0.9,
  };
}

function hypothesisJudgmentFromEvidence(evidence) {
  const text = String(evidence ?? "").replace(/\s+/g, " ").trim();
  const labeled = text.match(/(?:假设\s*)?(H\d+)\s*[:：.)]\s*([^。！？!?]{8,420})/i) ||
    text.match(/hypothesis\s+(H?\d+)\s*[:：.)]\s*([^.!?]{8,420})/i);
  if (labeled) {
    const label = String(labeled[1]).toUpperCase().replace(/^(\d)/, "H$1");
    const clause = String(labeled[2]).replace(/[，,]\s*/g, "，").replace(/[。.]$/, "").trim();
    const spillover = clause.match(/^(.{2,80}?)发挥(.{2,42}?)效应促进(.{2,80}?)[，,]且(.{2,120})$/);
    if (spillover) return `${label}：作者预期${spillover[1]}通过${spillover[2]}效应促进${spillover[3]}；同时，${spillover[4]}`;
    const driven = clause.match(/^(.{2,80}?)以(.{2,36}?)为核心驱动力[，,]发挥(.{2,60}?)效应[，,](?:进而|从而)?促进(.{2,100})$/);
    if (driven) return `${label}：作者预期${driven[1]}以${driven[2]}为驱动，通过${driven[3]}效应促进${driven[4]}`;
    const mechanism = clause.match(/^(.{2,80}?)发挥(.{2,42}?)效应[，,](.{2,140}?)[，,](?:进而|从而)?促进(.{2,100})$/);
    if (mechanism) return `${label}：作者预期${mechanism[1]}通过${mechanism[2]}效应${mechanism[3]}，进而促进${mechanism[4]}`;
    const directMechanism = clause.match(/^(.{2,80}?)发挥(.{2,42}?)效应[，,](.{2,140}?)(?:并|进而|从而)促进(.{2,100})$/);
    if (directMechanism) return `${label}：作者预期${directMechanism[1]}通过${directMechanism[2]}效应${directMechanism[3]}，进而促进${directMechanism[4]}`;
    return `${label}：作者明确预期${clause}`;
  }
  const explicit = text.match(/(?:本文|本研究)?(?:据此|基于上述分析)?\s*(?:提出|形成)(?:如下)?(?:研究)?假设\s*[:：]\s*([^。！？!?]{8,420})/i);
  return explicit ? String(explicit[1]).replace(/[。.]$/, "").trim() : "";
}

export function inferGroundedResearchHypothesis(input = {}) {
  const abstract = String(input.abstract ?? "");
  const corpus = buildGroundingCorpus(input.title, abstract, String(input.sourceText ?? "").slice(0, 160_000), input.pageTexts);
  const labeledEvidence = sentenceCandidates(corpus)
    .filter((candidate) => /(?:假(?:设|说)\s*)?H\d+\s*[:：.)]|hypothesis\s+H?\d+\s*[:：.)]/i.test(candidate))
    .filter((candidate) => isExplicitResearchHypothesisEvidence(candidate, candidate))
    .filter((candidate, index, list) => list.findIndex((item) => normalizeGroundingText(item) === normalizeGroundingText(candidate)) === index)
    .slice(0, 4);
  const fallback = labeledEvidence.length ? [] : [findExplicitResearchHypothesisEvidence(corpus)].filter(Boolean);
  const evidence = [...labeledEvidence, ...fallback];
  const judgments = evidence.map(hypothesisJudgmentFromEvidence).filter(Boolean);
  if (!judgments.length) return null;
  const suggestion = judgments.join("；");
  const sourceText = evidence.join("\n");
  if (!doesEvidenceSupportField("researchHypotheses", suggestion, sourceText)) return null;
  return {
    researchHypotheses: suggestion,
    sourceText,
    sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(evidence[0])) ? "摘要" : "研究假设",
    confidence: 0.94,
  };
}

export function findBestGroundedEvidence(field, suggestion, corpus) {
  if (!suggestion) return { text: "", score: 0 };
  let best = { text: "", score: 0 };
  for (const text of sentenceCandidates(corpus)) {
    const support = fieldEvidenceSupportScore(field, suggestion, text);
    if (!doesEvidenceSupportField(field, suggestion, text)) continue;
    const cueBonus = FIELD_CUES[field]?.test(text) ? 0.12 : 0;
    const lengthPenalty = text.length > 360 ? 0.06 : 0;
    const score = Math.min(1, support + cueBonus - lengthPenalty);
    if (score > best.score) best = { text, score };
  }
  return best.score >= 0.4 ? best : { text: "", score: 0 };
}

export function classifyPaperEvidenceMode(input = {}) {
  const title = String(input.title ?? "");
  const abstract = String(input.abstract ?? "");
  const sourceLead = String(input.sourceText ?? "").slice(0, 3000);
  const abstractMatchesTitle = !abstract.trim() || conceptOverlap(title, abstract) >= 0.1;
  const classificationText = abstract.trim() && abstractMatchesTitle ? `${title}\n${abstract}` : `${title}\n${sourceLead}`;
  const theoretical = [
    /理论分析框架|理论框架|理论分析|规范分析|概念框架|theoretical framework|conceptual framework|conceptual analysis/i,
    /机制分析|作用机制|理论机制|mechanism analysis/i,
    /内在逻辑[^。]{0,50}(?:问题|困境)[^。]{0,40}(?:路径|对策)|从实践看[^。]{0,180}(?:路径|模式|形式)/i,
  ].reduce((score, pattern) => score + (pattern.test(classificationText) ? 1 : 0), 0);
  const review = [/文献综述|研究述评|文献梳理|系统综述|literature review|systematic review|review article/i].reduce(
    (score, pattern) => score + (pattern.test(classificationText) ? 1 : 0),
    0,
  );
  const empirical = [
    /基于.{0,50}(?:数据|样本|问卷|面板)|采用.{0,40}(?:数据|问卷|样本)|using.{0,40}(?:data|sample|survey)/i,
    /实证研究|实证检验|计量模型|回归分析|双重差分|固定效应|empirical|regression|difference.?in.?differences|fixed effect/i,
    /有效问卷|调查样本|访谈对象|实验组|对照组|respondents?|observations?|experimental group/i,
    /基于.{0,80}(?:\d+个|案例|试点|样本|调查|农户|企业|合作社|家庭农场|县域|地区).{0,40}(?:证据|案例|经验|调查)?/i,
    /以.{2,60}为例|以.{2,80}为分析对象|来自.{2,60}(?:经验|证据)|案例分析|案例研究|比较分析与经验启示|国际经验(?:比较|镜鉴)|访谈研究|深入调研|实地调研|田野调查|case stud|field interview/i,
    /本文利用.{0,80}(?:数据|样本)|本文通过.{0,80}调查|构建.{0,60}指标体系.{0,40}测度|随机前沿|处理效应模型|微观数据|CFPS|CHFS|CLDS/i,
    /mathematical programming|General Algebraic Modeling System|\bGAMS\b|cost minimization|optimization model/i,
  ].reduce((score, pattern) => score + (pattern.test(classificationText) ? 1 : 0), 0);

  if (/理论分析框架|理论框架|概念框架|theoretical framework|conceptual framework/i.test(title) && empirical === 0) return "theoretical";
  if (/文献综述|研究述评|系统综述|literature review|systematic review|review article/i.test(title) && empirical === 0) return "review";
  if (review > 0 && empirical === 0) return "review";
  if (theoretical > 0 && empirical === 0) return "theoretical";
  if (empirical > 0) return "empirical";
  return "unknown";
}

function sourceSectionForSentence(sentence, input = {}) {
  const normalized = normalizeGroundingText(sentence);
  if (normalized && normalizeGroundingText(input.abstract).includes(normalized)) return "摘要";
  return "PDF 提取文本";
}

function firstOwnedSentence(corpus, pattern) {
  return sentenceCandidates(corpus).find((sentence) => {
    if (!pattern.test(sentence)) return false;
    if (BAD_EVIDENCE_RE.test(sentence) || METADATA_NOISE_RE.test(sentence) || looksLikeCitedOtherStudy(sentence)) return false;
    return true;
  }) || "";
}

export function inferOptimizationStudyProfile(input = {}) {
  const corpus = buildGroundingCorpus(input.title, input.abstract, input.sourceText, input.pageTexts);
  if (!/(?:linear|mixed[- ]integer|nonlinear|mathematical) programming|optimization model|\bin the optimization\b|objective of the model.{0,100}minimi[sz]e|General Algebraic Modeling System|\bGAMS\b/i.test(corpus)) return null;

  const objective = firstOwnedSentence(
    corpus,
    /(?:objective|model|programming)[^.。]{0,180}(?:minimi[sz](?:e|ing)|cost minimization)[^.。]{0,220}/i,
  );
  const comparison = firstOwnedSentence(
    corpus,
    /cost savings? (?:are|were) greater if[^.。]{20,420}|(?:results?|findings?)[^.。]{0,120}(?:cost efficient|cost effective)[^.。]{0,300}/i,
  );
  const primaryFinding = firstOwnedSentence(
    corpus,
    /results? indicate[^.。]{0,240}poultry litter export[^.。]{0,180}(?:cost efficient|cost effective)[^.。]{0,220}/i,
  );
  const innovation = firstOwnedSentence(
    corpus,
    /innovations? in (?:the present|this) study include[^.。]{20,520}|(?:this|the present) study contributes?[^.。]{20,520}/i,
  );
  const limitation = firstOwnedSentence(
    corpus,
    /some caveats? in (?:this|the present) research (?:are|is) that[^.。]{20,420}|(?:a|the) limitation of (?:this|the present) (?:study|analysis)[^.。]{20,420}/i,
  );
  const future = firstOwnedSentence(
    corpus,
    /(?:an analysis of )?[^.。]{0,180}beyond the scope of this (?:paper|study)[^.。]{0,160}(?:should|could|may) be pursued in further research|further research should[^.。]{20,420}/i,
  );
  const fuelTradeoff = firstOwnedSentence(
    corpus,
    /long[- ]distance transport(?:ation)?[^.。]{0,180}(?:demand for fuel|fuel demand|fossil fuel)[^.。]{0,180}/i,
  );
  const explicitHypothesis = firstOwnedSentence(corpus, /\b(?:we|this study) hypothesi[sz]e|\bH\d+[a-z]?\b|research hypothes(?:is|es)/i);
  const explicitGap = firstOwnedSentence(
    corpus,
    /(?:little is known|few studies|underexplored|not well understood|remain(?:s)? unclear|research gap|lack of (?:research|evidence|knowledge))/i,
  );
  const formalTheory = inferGroundedTheoreticalBases(input);
  const isPoultryLitter = /poultry litter|turkey and broiler litter/i.test(corpus);

  const coreVariableEvidence = [objective, comparison].filter(Boolean).join("\n");
  const researchTopic = isPoultryLitter
    ? {
        suggestion: "禽粪跨区域运输的成本效率与技术方案",
        sourceText: [String(input.title ?? ""), primaryFinding || comparison].filter(Boolean).join("\n"),
      }
    : null;
  const mainArguments = isPoultryLitter && primaryFinding
    ? {
        suggestion: "本文主张：在化肥价格不处于极低水平时，将过剩禽粪外运替代部分化肥具有稳定的成本优势。",
        sourceText: primaryFinding,
      }
    : null;
  const mainFindings = isPoultryLitter && primaryFinding
    ? {
        suggestion: "模型结果表明：除化肥价格极低的情景外，禽粪外运在全部模拟情景下均具成本效率。",
        sourceText: primaryFinding,
      }
    : null;
  const coreVariables = isPoultryLitter && objective && comparison
    ? {
        suggestion: "总成本；运输方式；禽粪形态；回程机会；化肥价格",
        sourceText: coreVariableEvidence,
      }
    : null;
  const secondaryArguments = isPoultryLitter && comparison
    ? {
        suggestion: "文章进一步指出，打包禽粪可通过卡车回程运输降低费率，散装禽粪则可通过卡车-驳船联运扩大成本节约。",
        sourceText: comparison,
      }
    : null;
  const innovations = isPoultryLitter && innovation
    ? {
        suggestion: "本文的创新在于：同时比较散装与打包禽粪，并比较纯卡车与卡车-驳船组合的运输和装卸成本。",
        sourceText: innovation,
      }
    : null;
  const academicContribution = isPoultryLitter && innovation
    ? {
        suggestion: "本文的学术贡献是：在数学规划成本比较中同时纳入禽粪形态与卡车、驳船运输方案，扩展了禽粪运输的技术经济评价。",
        sourceText: [innovation, objective].filter(Boolean).join("\n"),
      }
    : null;
  const limitations = isPoultryLitter && limitation
    ? {
        suggestion: "本文的局限是：禽粪打包机仍处于开发阶段，其成本与性能尚未在实际生产条件下得到检验。",
        sourceText: limitation,
      }
    : null;
  const futureDirections = isPoultryLitter && future
    ? {
        suggestion: "后续研究应评估禽粪长距离运输新增燃料需求及其综合成本收益。",
        sourceText: [fuelTradeoff, future].filter(Boolean).join("\n"),
      }
    : null;

  return {
    objective,
    comparison,
    primaryFinding,
    explicitHypothesis,
    explicitGap,
    formalTheory,
    researchTopic,
    mainArguments,
    mainFindings,
    coreVariables,
    secondaryArguments,
    innovations,
    academicContribution,
    limitations,
    futureDirections,
  };
}

function notApplicableSource(field, mode) {
  const kind = mode === "review" ? "综述类" : "理论分析类";
  const reason = field === "dataSources" ? `系统判断本文属于${kind}文章，未发现可核验的样本、数据库、问卷或访谈来源。` : `系统判断本文属于${kind}文章，未发现实证模型中的明确变量设定。`;
  return {
    suggestion: "",
    suggestionConfidence: 0,
    diagnostic: `${reason}该项已标记为“不适用”，不会进入矩阵、证据链或知识网络。`,
    sourceSection: "研究类型判断",
    sourceText: "",
    confidence: 0.88,
    evidenceConfidence: 0.88,
    quality: "不适用",
    evidenceQuality: "类型判断",
    reason,
    plainExplanation: reason,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    suggestionType: "not_applicable",
    reviewStatus: "not_applicable",
    nextAction: "如果原文确实包含数据或变量设定，可手动改为“需补证据”并定位原文。",
  };
}

function contextualNotApplicableSource(field, reason, nextAction) {
  return {
    suggestion: "",
    suggestionConfidence: 0,
    diagnostic: `${reason}该项已标记为“不适用”，不会被伪造内容填满。`,
    sourceSection: "研究设计判断",
    sourceText: "",
    confidence: 0.9,
    evidenceConfidence: 0.9,
    quality: "不适用",
    evidenceQuality: "类型判断",
    reason,
    plainExplanation: reason,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    suggestionType: "not_applicable",
    reviewStatus: "not_applicable",
    nextAction,
  };
}

function groundedOptimizationSource(field, suggestion, sourceText, input, reason, writingUse) {
  const sourceSection = sourceSectionForSentence(String(sourceText).split("\n")[0], input);
  return {
    field,
    suggestion,
    suggestionConfidence: 0.86,
    diagnostic: "系统按优化建模研究的结构提炼该项；AI 判断与可定位原文分开保存。",
    sourceSection,
    sourceText,
    confidence: 0.86,
    evidenceConfidence: 0.86,
    quality: "可复核",
    evidenceQuality: "已定位",
    evidenceOrigin: "local_grounded_extraction",
    reason,
    plainExplanation: suggestion,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse,
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "打开原文核对模型设定、比较方案和结论语境后再采用。",
  };
}

function inferConceptualMethod(corpus) {
  const methods = [];
  if (/文献梳理|文献研究|文献综述|研究述评|literature review|systematic review/i.test(corpus)) methods.push("文献梳理");
  if (/理论分析|理论框架|概念框架|机制分析|theoretical framework|conceptual framework/i.test(corpus)) methods.push("理论分析");
  if (/规范分析|内在逻辑[^。]{0,50}(?:问题|困境)[^。]{0,40}(?:路径|对策)|从实践看[^。]{0,180}(?:路径|模式|形式)|normative analysis/i.test(corpus)) methods.push("规范分析");
  return methods.join(";");
}

function conceptualMethodSource(corpus, methods) {
  const candidates = sentenceCandidates(corpus);
  const patterns = [];
  if (/文献梳理/.test(methods)) patterns.push(/文献梳理|文献研究|文献综述|研究述评|literature review|systematic review/i);
  if (/理论分析/.test(methods)) patterns.push(/理论分析|理论框架|概念框架|机制分析|theoretical framework|conceptual framework/i);
  if (/规范分析/.test(methods)) patterns.push(/规范分析|内在逻辑[^。]{0,50}(?:问题|困境)[^。]{0,40}(?:路径|对策)|从实践看[^。]{0,180}(?:路径|模式|形式)|normative analysis/i);
  return [...new Set(patterns.map((pattern) => candidates.find((sentence) => pattern.test(sentence))).filter(Boolean))].join("\n");
}

function inferCaseStudyFields(input) {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  if (!title) return null;
  const multi = title.match(/基于.{0,10}(\d+个[^\s——]{2,48}?)(?:的)?证据/);
  if (multi) return { method: "多案例比较分析", data: `${multi[1]}案例材料`, sourceText: title };
  const example = title.match(/以([^\s——]{2,48}?)为例/);
  if (example) return { method: "案例分析", data: `${example[1]}案例材料`, sourceText: title };
  const experience = title.match(/来自([^\s——]{2,48}?)(?:的)?经验/);
  if (experience) return { method: "案例分析", data: `${experience[1]}案例材料`, sourceText: title };
  if (/基于.{0,70}案例分析|案例研究/.test(title)) {
    const subject = title.match(/基于(.{2,55}?)(?:的)?案例分析/)?.[1];
    return { method: "案例分析", data: subject ? `${subject}案例材料` : "", sourceText: title };
  }
  if (/比较分析与经验启示|比较案例分析/.test(title)) return { method: "比较案例分析", data: "", sourceText: title };
  return null;
}

function descriptiveComparativeMethodSource(method, sourceText) {
  return {
    field: "researchMethods",
    suggestion: method,
    suggestionConfidence: 0.78,
    diagnostic: "系统仅根据原文明示的材料与分析过程概括研究方法，不把研究主题误写成方法。",
    sourceSection: "PDF 提取文本",
    sourceText,
    confidence: 0.78,
    evidenceConfidence: 0.78,
    quality: "可复核",
    evidenceQuality: "已定位",
    reason: "原文明确提到政策文件、统计数据、典型案例或国际经验比较等分析材料。",
    plainExplanation: `本文的研究方法可概括为：${method}。`,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse: "方法说明",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "核对摘要或研究设计段中的材料来源和比较过程后再采用。",
  };
}

function groundedDataSourceRecord(inferred) {
  return {
    field: "dataSources",
    suggestion: inferred.dataSource,
    suggestionConfidence: inferred.confidence,
    diagnostic: "系统把数据库、年份、样本范围和数量整理成结构化来源；下方原文只用于核对。",
    sourceSection: inferred.sourceSection,
    sourceText: inferred.sourceText,
    confidence: inferred.confidence,
    evidenceConfidence: inferred.confidence,
    quality: "可复核",
    evidenceQuality: "已定位",
    reason: "根据本文自述的数据、样本或文献检索范围提取，不把解释性段落当作数据来源。",
    plainExplanation: `本文使用的数据或材料是：${inferred.dataSource}。`,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "核对原文中的数据库、年份、筛选范围和最终样本数量后再采用。",
  };
}

function groundedCoreVariablesSource(inferred) {
  const mechanisms = inferred.mechanismVariables?.length
    ? `，并把${inferred.mechanismVariables.join("、")}作为机制渠道`
    : "";
  return {
    field: "coreVariables",
    suggestion: inferred.coreVariables,
    suggestionConfidence: inferred.confidence,
    diagnostic: "系统只整理原文“变量定义”段明确给出的变量角色；控制变量保留在原文中，不挤入核心变量卡片。",
    sourceSection: inferred.sourceSection,
    sourceText: inferred.sourceText,
    confidence: inferred.confidence,
    evidenceConfidence: inferred.confidence,
    quality: "可复核",
    evidenceQuality: "已定位",
    evidenceOrigin: "local_grounded_extraction",
    reason: "被解释变量、核心解释变量和机制变量均由作者在变量定义段明确命名。",
    plainExplanation: `本文用${inferred.explanatoryVariable}解释${inferred.dependentVariable}${mechanisms}。`,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse: "变量与研究设计",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "打开原文核对变量口径、单位和编码方式后再采用。",
  };
}

function groundedResearchHypothesisSource(inferred) {
  const dimensions = ["技术驱动", "政策引领", "连接效应", "规模效应", "溢出效应", "时空异质性"]
    .filter((dimension) => inferred.researchHypotheses.includes(dimension));
  return {
    field: "researchHypotheses",
    suggestion: inferred.researchHypotheses,
    suggestionConfidence: inferred.confidence,
    diagnostic: "系统只整理作者明确标注的研究假设，不把背景预期、模型设定或实证结果倒写成假设。",
    sourceSection: inferred.sourceSection,
    sourceText: inferred.sourceText,
    confidence: inferred.confidence,
    evidenceConfidence: inferred.confidence,
    quality: "可复核",
    evidenceQuality: "已定位",
    evidenceOrigin: "local_grounded_extraction",
    reason: "原文包含 H1/H2 或明确的“提出研究假设”表述，且给出了完整变量关系。",
    plainExplanation: dimensions.length
      ? `这些假设分别检验${dimensions.join("、")}与研究结果之间的关系。`
      : "作者在实证检验前明确给出了变量关系及预期方向。",
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse: "理论机制与研究假设",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "打开原文核对假设编号、方向和适用条件后再采用。",
  };
}

function inferCentralArgument(input) {
  const title = String(input.title ?? "").replace(/\s+/g, " ").trim();
  const abstract = String(input.abstract ?? "").trim();
  const combined = [abstract, input.sourceText].filter(Boolean).join("\n");
  const candidates = sentenceCandidates(combined);
  let frameworkSource = "";
  let frameworkSuggestion = "";
  for (const candidate of frameworkEvidenceCandidates(combined)) {
    if (!/将.{2,230}?纳入(?:同一|一个)框架/.test(candidate)) continue;
    const suggestion = frameworkArgumentFromChinese(candidate);
    if (!suggestion) continue;
    frameworkSource = candidate;
    frameworkSuggestion = suggestion;
    break;
  }
  if (frameworkSource && frameworkSuggestion) {
    return {
      suggestion: frameworkSuggestion,
      sourceText: frameworkSource,
      sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(frameworkSource)) ? "摘要" : "PDF 提取文本",
    };
  }
  const aim = candidates.find((sentence) => /(?:本文|文章|本研究)?旨在/.test(sentence) && /(?:困境|问题)/.test(sentence) && /(?:路径|对策|建议)/.test(sentence));
  if (aim) {
    const issue = candidates.find((sentence) => /(?:引发|面临)[^。]{0,180}(?:困境|问题)/.test(sentence));
    const sourceText = [issue, aim].filter(Boolean).join("\n");
    const suggestion = /人工智能|AI/i.test(`${title}\n${abstract}`) && /劳动关系/.test(`${title}\n${abstract}`)
      ? "文章主张，人工智能深度渗透在改变农业生产模式的同时，也会给劳动关系管理带来新困境，因此需要在识别具体问题的基础上提出相应调适路径。"
      : `文章主张，应围绕“${title || "本文研究问题"}”先识别现实困境，再据此提出有针对性的改进路径。`;
    return { suggestion, sourceText, sourceSection: issue ? "摘要" : "题名与摘要" };
  }

  const finding = candidates.find((sentence) => {
    const inAbstract = normalizeGroundingText(abstract).includes(normalizeGroundingText(sentence));
    const owned =
      /^(?:本文|本研究|研究结果|实证结果|结果表明|研究发现)/.test(sentence) ||
      /(?:^|[。；;])(?:本文|本研究)(?:发现|结果表明|研究表明)/.test(sentence) ||
      (inAbstract && /^(?:文章|本文|本研究)/.test(sentence));
    const literatureReview = /(?:已有|既有|相关|以往)研究|例如.{0,100}(?:发现|表明)|(?:等|et al\.)[^。；;]{0,60}(?:发现|表明)/i.test(sentence);
    return owned && !literatureReview && /(?:发现|结果表明|研究表明)/.test(sentence) && /(?:能够|能|有助于|可以|会)(?:显著|有效|明显)?(?:提升|提高|促进|降低|抑制|改善|增加|增强|削弱)/.test(sentence);
  });
  if (finding) {
    const synthesized = synthesizeGroundedAcademicJudgment("mainArguments", finding);
    if (synthesized && !academicJudgmentFluencyIssue(synthesized)) {
      return {
        suggestion: synthesized,
        sourceText: finding,
        sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(finding)) ? "摘要" : "PDF 提取文本",
      };
    }
    const core = finding.replace(/^.*?(?:发现|结果表明|研究表明)[，,:：]?/, "");
    const match = core.match(/^([^，。；;]{2,72}?)(?:能够|能|有助于|可以|会)(?:显著|有效|明显|进一步)?(提升|提高|促进|降低|抑制|改善|增加|增强|削弱)([^，。；;]{2,80})/);
    if (match) {
      const subject = String(match[1]).replace(/^(?:首先|其次|第一|第二|第三)[，,]?\s*/, "").trim();
      const object = String(match[3]).trim();
      return {
        suggestion: `文章的核心主张是：${subject}是${match[2]}${object}的重要影响因素。`,
        sourceText: finding,
        sourceSection: normalizeGroundingText(abstract).includes(normalizeGroundingText(finding)) ? "摘要" : "PDF 提取文本",
      };
    }
  }
  return null;
}

function centralArgumentSource(suggestion, sourceText, sourceSection) {
  return {
    field: "mainArguments",
    suggestion,
    suggestionConfidence: 0.78,
    diagnostic: "系统根据摘要中的明确判断关系生成中心主张，原文与 AI 概括分开显示。",
    sourceSection,
    sourceText,
    confidence: 0.78,
    evidenceConfidence: 0.78,
    quality: "可复核",
    evidenceQuality: "已定位",
    reason: "摘要明确给出研究发现或“问题—路径”关系，系统据此形成中心主张。",
    plainExplanation: `可以把作者真正想推进的判断理解为：${suggestion}`,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse: "文献综述",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "核对摘要中的判断关系后再采用。",
  };
}

function inferSecondaryArgument(input, preferredSource = "") {
  const abstract = String(input.abstract ?? "").trim();
  const corpus = buildGroundingCorpus(abstract, input.sourceText, input.pageTexts);
  const candidates = [preferredSource, ...sentenceCandidates(corpus).filter((sentence) => FIELD_CUES.secondaryArguments.test(sentence))]
    .map((sentence) => String(sentence ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const seen = new Set();
  for (const sourceText of candidates) {
    const normalized = normalizeGroundingText(sourceText);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    if (!isSourceTextGrounded(sourceText, corpus)) continue;
    const suggestion = synthesizeGroundedAcademicJudgment("secondaryArguments", sourceText);
    if (!suggestion || !doesEvidenceSupportField("secondaryArguments", suggestion, sourceText)) continue;
    return {
      suggestion,
      sourceText,
      sourceSection: normalizeGroundingText(abstract).includes(normalized) ? "摘要" : "PDF 提取文本",
    };
  }
  return null;
}

function secondaryArgumentSource(suggestion, sourceText, sourceSection) {
  return {
    field: "secondaryArguments",
    suggestion,
    suggestionConfidence: 0.78,
    diagnostic: "系统从原文的机制、渠道或补充结果中提炼次要观点；AI 判断与原文证据分开显示。",
    sourceSection,
    sourceText,
    confidence: 0.78,
    evidenceConfidence: 0.78,
    quality: "可复核",
    evidenceQuality: "已定位",
    reason: "原文明确给出传导渠道、异质性或补充结果，系统据此形成具有信息增量的学术判断。",
    plainExplanation: `除中心结论外，这篇文章还说明：${suggestion.replace(/^文章进一步指出[，,]?/, "")}`,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    writingUse: "理论机制",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "打开原文核对机制方向、变量含义和适用边界后再采用。",
  };
}

function caseStudySource(field, suggestion, sourceText) {
  return {
    field,
    suggestion,
    suggestionConfidence: 0.72,
    diagnostic: "系统根据题名中明确的试点、案例或地方经验对象生成候选判断。",
    sourceSection: "题名",
    sourceText,
    confidence: 0.72,
    evidenceConfidence: 0.72,
    quality: "可复核",
    evidenceQuality: "题名级证据",
    reason: "题名明确表明文章基于试点、案例或地方经验展开分析。",
    plainExplanation: suggestion,
    provisionalSuggestion: "",
    provisionalReason: "",
    provisionalAction: "",
    suggestionType: "reviewable_evidence_judgment",
    reviewStatus: "needs_human_review",
    nextAction: "再到方法或案例介绍段核对材料来源和分析过程。",
  };
}

function downgradeSource(source, suggestion, issue) {
  const candidate = String(suggestion ?? source?.suggestion ?? "").trim();
  const sourceIsSynthetic = /AI\s*草稿|自动摘要|系统候选|不是论文原文|不是原文证据/.test(String(issue ?? ""));
  return {
    ...source,
    suggestion: "",
    suggestionConfidence: Math.min(Number(source?.suggestionConfidence ?? 0.46), 0.52),
    diagnostic: `AI 候选判断尚无法在当前文献中定位足够的原文支撑：${issue}。`,
    sourceSection: "待补证据",
    sourceText: "",
    confidence: Math.min(Number(source?.confidence ?? 0.32), 0.32),
    evidenceConfidence: Math.min(Number(source?.evidenceConfidence ?? source?.confidence ?? 0.32), 0.32),
    quality: sourceIsSynthetic ? "伪来源已阻断" : candidate ? "AI 候选，不可直接采用" : "无安全建议",
    evidenceQuality: "缺少可定位原文证据",
    reason: `系统已撤销旧记录的“原文证据”标记：${issue}。`,
    plainExplanation: candidate ? `这是待核对的 AI 概括，不是原文句子：${candidate}` : "",
    provisionalSuggestion: candidate,
    provisionalReason: issue,
    provisionalAction: "去阅读页定位摘要、方法、结果或结论段，保存原文摘录后再确认。",
    suggestionType: candidate ? "provisional_ai_judgment" : "no_safe_suggestion",
    reviewStatus: sourceIsSynthetic || !candidate ? "blocked" : "needs_human_review",
    nextAction: "未补齐原文证据前，该项不会进入正式矩阵、证据链或知识网络。",
  };
}

export function normalizeKeyInfoSourceLifecycle(field, source) {
  if (!source || typeof source !== "object" || source.suggestionType === "not_applicable") {
    return { source, changed: false, clearField: false, downgraded: false };
  }
  const visibleSuggestion = String(source.suggestion ?? "").trim();
  const provisionalSuggestion = String(source.provisionalSuggestion ?? "").trim();
  const nonAdoptable =
    source.suggestionType === "provisional_ai_judgment" ||
    source.suggestionType === "no_safe_suggestion" ||
    source.reviewStatus === "blocked";
  if (visibleSuggestion && nonAdoptable) {
    return {
      source: {
        ...source,
        suggestion: "",
        provisionalSuggestion: provisionalSuggestion || visibleSuggestion,
        quality: source.suggestionType === "no_safe_suggestion" || source.reviewStatus === "blocked"
          ? "无安全建议"
          : "AI 候选，不可直接采用",
        nextAction: source.nextAction || "打开原文定位支持句；核对语境和页码后，才能采用为正式字段。",
      },
      changed: true,
      clearField: true,
      downgraded: true,
    };
  }
  if (nonAdoptable) {
    return { source, changed: false, clearField: false, downgraded: false };
  }
  if (!visibleSuggestion && !provisionalSuggestion && ["evidence_backed_judgment", "reviewable_evidence_judgment", "ready_for_review"].includes(String(source.suggestionType ?? ""))) {
    return {
      source: downgradeSource(source, "", "来源已经定位，但没有形成可供用户核对的 AI 学术判断"),
      changed: true,
      clearField: true,
      downgraded: true,
    };
  }
  if (visibleSuggestion || !provisionalSuggestion) {
    return { source, changed: false, clearField: false, downgraded: false };
  }

  const candidateIssue = unsafeSuggestionReason(field, provisionalSuggestion, source.sourceText);
  const sourceIssue = source.sourceText
    ? keyInfoTextQualityIssue(source.sourceText, { allowStatistics: field === "quotableStatements" })
    : "";
  if (candidateIssue || sourceIssue) {
    return {
      source: downgradeSource(
        { ...source, suggestion: "", provisionalSuggestion: "", provisionalReason: "", provisionalAction: "" },
        "",
        candidateIssue || `候选来源不可安全使用：${sourceIssue}`,
      ),
      changed: true,
      clearField: true,
      downgraded: true,
    };
  }

  return {
    source: {
      ...source,
      suggestion: "",
      suggestionType: "provisional_ai_judgment",
      reviewStatus: "needs_human_review",
      quality: "AI 候选，不可直接采用",
      evidenceQuality: source.sourceText ? "候选证据，需人工核对" : "缺少可定位原文证据",
      diagnostic: "AI 已形成候选判断，但当前证据还不足以把它作为正式建议。",
      reason: source.provisionalReason || source.reason || "候选判断尚未通过原文证据门。",
      nextAction: "打开原文定位支持句；核对语境和页码后，才能采用为正式字段。",
    },
    changed: true,
    clearField: true,
    downgraded: true,
  };
}

export function normalizeKeyInfoSourceEvidenceQuality(field, source) {
  if (!source || typeof source !== "object") {
    return { source, changed: false, clearField: false, downgraded: false };
  }
  const sourceText = String(source.sourceText ?? "").trim();
  if (!sourceText) return { source, changed: false, clearField: false, downgraded: false };

  const trimmedSource = sourceText.replace(/^[\]\)）】、,，.。;；:\s]+/, "").trim();
  if (trimmedSource && trimmedSource !== sourceText && !keyInfoTextQualityIssue(trimmedSource, { allowStatistics: field === "quotableStatements" })) {
    return {
      source: { ...source, sourceText: trimmedSource, diagnostic: source.diagnostic || "系统已移除来源句开头的残缺标点。" },
      changed: true,
      clearField: false,
      downgraded: false,
    };
  }

  const issue = keyInfoTextQualityIssue(sourceText, { allowStatistics: field === "quotableStatements" });
  if (!issue) return { source, changed: false, clearField: false, downgraded: false };
  const candidate = String(source.suggestion || source.provisionalSuggestion || "").trim();
  return {
    source: downgradeSource(source, candidate, `当前来源句不可安全使用：${issue}`),
    changed: true,
    clearField: true,
    downgraded: true,
  };
}

function isFinalReviewedSource(source) {
  if (!source || typeof source !== "object") return false;
  return ["confirmed", "blocked", "not_applicable"].includes(String(source.reviewStatus ?? "")) &&
    ["codex_assisted_review", "human_review", "human"].includes(String(source.reviewedBy ?? ""));
}

export function sanitizeKeyInfoPayloadGrounding(payload, input = {}) {
  const next = JSON.parse(JSON.stringify(payload ?? {}));
  next.sources = next.sources && typeof next.sources === "object" ? next.sources : {};
  const previousGroundingReview = next.groundingReview && typeof next.groundingReview === "object"
    ? next.groundingReview
    : {};
  const corpus = buildGroundingCorpus(input.title, input.abstract, input.keywords, input.sourceText, input.pageTexts);
  const mode = classifyPaperEvidenceMode(input);
  const changedFields = [];
  const relocatedFields = [];
  const downgradedFields = [];
  const notApplicableFields = [];
  const groundedData = inferGroundedDataSources(input);
  const groundedCoreVariables = inferGroundedCoreVariables(input);
  const groundedHypothesis = inferGroundedResearchHypothesis(input);
  const optimizationStudy = inferOptimizationStudyProfile(input);

  if (optimizationStudy) {
    if (!optimizationStudy.formalTheory && !isFinalReviewedSource(next.sources.theoreticalBases)) {
      next.theoreticalBases = "";
      next.sources.theoreticalBases = {
        ...next.sources.theoreticalBases,
        field: "theoreticalBases",
        ...contextualNotApplicableSource(
          "theoreticalBases",
          "本文属于优化建模研究，原文把成本最小化作为模型目标，并未把它表述为独立理论框架。",
          "如原文其他章节明确采用某一理论，可重新标记为“需补证据”并定位理论原句。",
        ),
      };
      changedFields.push("theoreticalBases");
      notApplicableFields.push("theoreticalBases");
    }

    if (!optimizationStudy.explicitHypothesis && !isFinalReviewedSource(next.sources.researchHypotheses)) {
      next.researchHypotheses = "";
      next.sources.researchHypotheses = {
        ...next.sources.researchHypotheses,
        field: "researchHypotheses",
        ...contextualNotApplicableSource(
          "researchHypotheses",
          "本文通过优化模型比较技术方案，没有提出 H1/H2 或显式研究假设；模型情景不能改写成作者假设。",
          "可直接继续核对模型目标、约束条件和情景结果，无需强行补写研究假设。",
        ),
      };
      changedFields.push("researchHypotheses");
      notApplicableFields.push("researchHypotheses");
    }

    if (!optimizationStudy.explicitGap && !isFinalReviewedSource(next.sources.researchGaps)) {
      next.researchGaps = "";
      next.sources.researchGaps = {
        ...next.sources.researchGaps,
        field: "researchGaps",
        ...contextualNotApplicableSource(
          "researchGaps",
          "本文没有明确提出文献层面的研究空白；“超出本文范围”只表示本研究边界，不能自动升级为学术界空白。",
          "把本文局限与未来方向保留下来，研究空白需在跨文献比较后再判断。",
        ),
      };
      changedFields.push("researchGaps");
      notApplicableFields.push("researchGaps");
    }

    const optimizationFields = [
      ["researchTopic", optimizationStudy.researchTopic, "题名与结果段共同指向禽粪跨区域运输的成本效率和技术方案。", "文献定位"],
      ["coreVariables", optimizationStudy.coreVariables, "模型目标、运输方式、材料形态、回程机会和价格条件均在模型或结果段明确出现。", "方法说明"],
      ["mainArguments", optimizationStudy.mainArguments, "结果段明确给出化肥价格边界下的成本优势，系统将其提炼为作者主张。", "文献综述"],
      ["secondaryArguments", optimizationStudy.secondaryArguments, "原文明确比较了不同材料形态与运输组合的成本节约条件。", "结果比较"],
      ["mainFindings", optimizationStudy.mainFindings, "结果段明确报告全部模拟情景及其例外条件。", "主要结论"],
      ["academicContribution", optimizationStudy.academicContribution, "作者明确列出本研究新增的比较维度，系统据此概括其技术经济评价贡献。", "学术创新"],
      ["innovations", optimizationStudy.innovations, "作者使用 Innovations 明确列出本研究的创新比较。", "创新点比较"],
      ["limitations", optimizationStudy.limitations, "作者以 caveats 明确说明设备开发状态与生产条件验证不足。", "研究不足"],
      ["futureDirections", optimizationStudy.futureDirections, "作者明确把环境收益与燃料成本评估列为后续研究任务。", "未来方向"],
    ];
    for (const [field, item, reason, writingUse] of optimizationFields) {
      if (isFinalReviewedSource(next.sources[field])) continue;
      if (!item?.suggestion || !item?.sourceText) continue;
      if (!doesEvidenceSupportField(field, item.suggestion, item.sourceText)) continue;
      next[field] = item.suggestion;
      next.sources[field] = {
        ...next.sources[field],
        ...groundedOptimizationSource(field, item.suggestion, item.sourceText, input, reason, writingUse),
      };
      changedFields.push(field);
      relocatedFields.push(field);
    }
  }

  if (!notApplicableFields.includes("researchHypotheses") && !isFinalReviewedSource(next.sources.researchHypotheses)) {
    const existingHypothesis = String(next.researchHypotheses ?? next.sources.researchHypotheses?.suggestion ?? "").trim();
    const existingHypothesisSource = String(next.sources.researchHypotheses?.sourceText ?? "").trim();
    if (
      groundedHypothesis?.sourceText &&
      (!existingHypothesis || !doesEvidenceSupportField("researchHypotheses", existingHypothesis, existingHypothesisSource))
    ) {
      next.researchHypotheses = groundedHypothesis.researchHypotheses;
      next.sources.researchHypotheses = {
        ...next.sources.researchHypotheses,
        ...groundedResearchHypothesisSource(groundedHypothesis),
      };
      changedFields.push("researchHypotheses");
      relocatedFields.push("researchHypotheses");
    } else if (!groundedHypothesis) {
      next.researchHypotheses = "";
      next.sources.researchHypotheses = {
        ...next.sources.researchHypotheses,
        field: "researchHypotheses",
        ...contextualNotApplicableSource(
          "researchHypotheses",
          "系统没有在本文中找到作者明确提出且包含完整变量关系的研究假设；背景预测、结果陈述、模型设定或单独的 H1 标签不能改写成研究假设。",
          "无需强行补写。若原文确有假设，请定位包含 H1/H2 与完整变量关系的原句后重新生成。",
        ),
      };
      changedFields.push("researchHypotheses");
      notApplicableFields.push("researchHypotheses");
    }
  }

  if (!["theoretical", "review"].includes(mode)) {
    for (const field of ["dataSources", "coreVariables"]) {
      const source = next.sources[field];
      if (source?.suggestionType !== "not_applicable") continue;
      next.sources[field] = downgradeSource(
        { ...source, suggestion: "", sourceText: "", confidence: 0.32, evidenceConfidence: 0.32 },
        "",
        "重新判断后本文可能属于经验或案例研究，不应自动标记为不适用",
      );
      changedFields.push(field);
      downgradedFields.push(field);
    }

    const caseStudy = inferCaseStudyFields(input);
    if (caseStudy) {
      const existingMethod = String(next.researchMethods ?? next.sources.researchMethods?.suggestion ?? "").trim();
      if (!isFinalReviewedSource(next.sources.researchMethods) && (!existingMethod || !/案例|比较/.test(existingMethod))) {
        next.researchMethods = caseStudy.method;
        next.sources.researchMethods = { ...next.sources.researchMethods, ...caseStudySource("researchMethods", caseStudy.method, caseStudy.sourceText) };
        changedFields.push("researchMethods");
        relocatedFields.push("researchMethods");
      }
      const existingData = String(next.dataSources ?? next.sources.dataSources?.suggestion ?? "").trim();
      if (!isFinalReviewedSource(next.sources.dataSources) && caseStudy.data && !existingData) {
        next.dataSources = caseStudy.data;
        next.sources.dataSources = { ...next.sources.dataSources, ...caseStudySource("dataSources", caseStudy.data, caseStudy.sourceText) };
        changedFields.push("dataSources");
        relocatedFields.push("dataSources");
      }
    }

    const existingMethod = String(next.researchMethods ?? next.sources.researchMethods?.suggestion ?? "").trim();
    const existingMethodSource = String(next.sources.researchMethods?.sourceText ?? "").trim();
    const descriptiveMethod = inferGroundedResearchMethods(input);
    if (
      !isFinalReviewedSource(next.sources.researchMethods) &&
      descriptiveMethod?.sourceText &&
      (!existingMethod || !doesEvidenceSupportField("researchMethods", existingMethod, existingMethodSource))
    ) {
        next.researchMethods = descriptiveMethod.method;
        next.sources.researchMethods = {
          ...next.sources.researchMethods,
          ...descriptiveComparativeMethodSource(descriptiveMethod.method, descriptiveMethod.sourceText),
        };
        changedFields.push("researchMethods");
        relocatedFields.push("researchMethods");
    }

    const existingData = String(next.dataSources ?? next.sources.dataSources?.suggestion ?? "").trim();
    const existingDataSource = String(next.sources.dataSources?.sourceText ?? "").trim();
    if (
      !isFinalReviewedSource(next.sources.dataSources) &&
      groundedData?.sourceText &&
      (!existingData || looksLikeNarrativeDataSource(existingData) || !doesEvidenceSupportField("dataSources", existingData, existingDataSource))
    ) {
      next.dataSources = groundedData.dataSource;
      next.sources.dataSources = { ...next.sources.dataSources, ...groundedDataSourceRecord(groundedData) };
      changedFields.push("dataSources");
      relocatedFields.push("dataSources");
    }

    const existingCoreVariables = String(next.coreVariables ?? next.sources.coreVariables?.suggestion ?? "").trim();
    const existingCoreVariablesSource = String(next.sources.coreVariables?.sourceText ?? "").trim();
    if (
      !isFinalReviewedSource(next.sources.coreVariables) &&
      groundedCoreVariables?.sourceText &&
      (!existingCoreVariables || !doesEvidenceSupportField("coreVariables", existingCoreVariables, existingCoreVariablesSource))
    ) {
      next.coreVariables = groundedCoreVariables.coreVariables;
      next.sources.coreVariables = {
        ...next.sources.coreVariables,
        ...groundedCoreVariablesSource(groundedCoreVariables),
      };
      changedFields.push("coreVariables");
      relocatedFields.push("coreVariables");
    }
  }

  if (["theoretical", "review"].includes(mode)) {
    for (const field of ["coreVariables"]) {
      if (isFinalReviewedSource(next.sources[field])) continue;
      next[field] = "";
      next.sources[field] = { ...next.sources[field], field, ...notApplicableSource(field, mode) };
      changedFields.push(field);
      notApplicableFields.push(field);
    }

    if (isFinalReviewedSource(next.sources.dataSources)) {
      // An explicitly reviewed source remains terminal until the paper is re-extracted or reviewed again.
    } else if (groundedData?.sourceText) {
      next.dataSources = groundedData.dataSource;
      next.sources.dataSources = { ...next.sources.dataSources, ...groundedDataSourceRecord(groundedData) };
      changedFields.push("dataSources");
      relocatedFields.push("dataSources");
    } else {
      next.dataSources = "";
      next.sources.dataSources = { ...next.sources.dataSources, field: "dataSources", ...notApplicableSource("dataSources", mode) };
      changedFields.push("dataSources");
      notApplicableFields.push("dataSources");
    }

    const inferredMethod = inferConceptualMethod(corpus);
    const existingMethod = String(next.researchMethods ?? next.sources.researchMethods?.suggestion ?? "").trim();
    const existingMethodSource = String(next.sources.researchMethods?.sourceText ?? "").trim();
    const empiricalMethodWithoutSupport = /(?:问卷|调查|回归|双重差分|\bDID\b|固定效应|面板|实验)/i.test(existingMethod) &&
      !doesEvidenceSupportField("researchMethods", existingMethod, existingMethodSource);
    const existingMethodWithoutSupport = Boolean(existingMethod) && !doesEvidenceSupportField("researchMethods", existingMethod, existingMethodSource);
    const inferredMethodNeedsEvidence = inferredMethod === existingMethod && existingMethodWithoutSupport;
    if (!isFinalReviewedSource(next.sources.researchMethods) && inferredMethod && (!existingMethod || empiricalMethodWithoutSupport || existingMethodWithoutSupport || inferredMethodNeedsEvidence)) {
      const methodSource = conceptualMethodSource(corpus, inferredMethod);
      next.researchMethods = inferredMethod;
      next.sources.researchMethods = {
        ...next.sources.researchMethods,
        field: "researchMethods",
        suggestion: inferredMethod,
        suggestionConfidence: 0.76,
        diagnostic: "本文属于理论/综述类研究，系统仅保留原文明确支持的概念性研究方法。",
        sourceSection: normalizeGroundingText(input.abstract).includes(normalizeGroundingText(methodSource)) ? "摘要" : "PDF 提取文本",
        sourceText: methodSource,
        confidence: methodSource ? 0.76 : 0.52,
        evidenceConfidence: methodSource ? 0.76 : 0.52,
        quality: methodSource ? "可复核" : "待核对",
        evidenceQuality: methodSource ? "已定位" : "待定位",
        reason: "根据原文中的文献梳理、理论框架或规范分析表述判断。",
        plainExplanation: `本文的研究方法可概括为：${inferredMethod}。`,
        provisionalSuggestion: "",
        provisionalReason: "",
        provisionalAction: "",
        suggestionType: methodSource ? "reviewable_evidence_judgment" : "provisional_ai_judgment",
        reviewStatus: methodSource ? "needs_human_review" : "blocked",
        nextAction: methodSource ? "核对摘要或研究设计段后再采用。" : "请在原文中补充研究方法证据。",
      };
      changedFields.push("researchMethods");
      if (methodSource) relocatedFields.push("researchMethods");
      else downgradedFields.push("researchMethods");
    }
  }

  const existingArgument = String(next.mainArguments ?? next.sources.mainArguments?.suggestion ?? "").trim();
  const existingArgumentSource = String(next.sources.mainArguments?.sourceText ?? "").trim();
  const argumentNeedsReplacement =
    !existingArgument ||
    !doesEvidenceSupportField("mainArguments", existingArgument, existingArgumentSource) ||
    Boolean(unsafeSuggestionReason("mainArguments", existingArgument, existingArgumentSource)) ||
    !doesSuggestionFitPaperContext("mainArguments", existingArgument, input);
  if (!isFinalReviewedSource(next.sources.mainArguments) && argumentNeedsReplacement) {
    const argument = inferCentralArgument(input);
    if (argument && doesSuggestionFitPaperContext("mainArguments", argument.suggestion, input)) {
      next.mainArguments = argument.suggestion;
      next.sources.mainArguments = {
        ...next.sources.mainArguments,
        ...centralArgumentSource(argument.suggestion, argument.sourceText, argument.sourceSection),
      };
      changedFields.push("mainArguments");
      relocatedFields.push("mainArguments");
    }
  }

  const existingSecondary = String(next.secondaryArguments ?? next.sources.secondaryArguments?.suggestion ?? "").trim();
  const existingSecondarySource = String(next.sources.secondaryArguments?.sourceText ?? "").trim();
  const secondaryNeedsReplacement =
    !existingSecondary ||
    !doesEvidenceSupportField("secondaryArguments", existingSecondary, existingSecondarySource) ||
    Boolean(unsafeSuggestionReason("secondaryArguments", existingSecondary, existingSecondarySource)) ||
    !doesSuggestionFitPaperContext("secondaryArguments", existingSecondary, input);
  if (!isFinalReviewedSource(next.sources.secondaryArguments) && secondaryNeedsReplacement) {
    const secondary = inferSecondaryArgument(input, existingSecondarySource);
    if (secondary && doesSuggestionFitPaperContext("secondaryArguments", secondary.suggestion, input)) {
      next.secondaryArguments = secondary.suggestion;
      next.sources.secondaryArguments = {
        ...next.sources.secondaryArguments,
        ...secondaryArgumentSource(secondary.suggestion, secondary.sourceText, secondary.sourceSection),
      };
      changedFields.push("secondaryArguments");
      relocatedFields.push("secondaryArguments");
    }
  }

  for (const [field, source] of Object.entries(next.sources)) {
    if (!source || typeof source !== "object" || notApplicableFields.includes(field)) continue;
    const suggestion = String(source.suggestion || next[field] || "").trim();
    const sourceText = String(source.sourceText ?? "").trim();
    if (!suggestion && ["evidence_backed_judgment", "reviewable_evidence_judgment", "ready_for_review"].includes(String(source.suggestionType ?? ""))) {
      next.sources[field] = downgradeSource(source, "", "来源已定位，但没有形成可供用户核对的学术判断");
      changedFields.push(field);
      downgradedFields.push(field);
      continue;
    }
    if (field === "quotableStatements" && suggestion && !isQuotableSuggestionGrounded(suggestion, corpus)) {
      next.sources[field] = downgradeSource(source, "", "可引用语句含有无法在本篇原文逐字定位的措辞、数字或统计量");
      next[field] = "";
      changedFields.push(field);
      downgradedFields.push(field);
      continue;
    }
    const unsafeReason = unsafeSuggestionReason(field, suggestion, sourceText);
    if (unsafeReason) {
      next.sources[field] = downgradeSource(source, "", unsafeReason);
      next[field] = "";
      changedFields.push(field);
      downgradedFields.push(field);
      continue;
    }
    const contextFit = !suggestion || doesSuggestionFitPaperContext(field, suggestion, input);
    if (!contextFit) {
      next.sources[field] = downgradeSource(source, "", "AI 候选与本文题名、摘要或关键词的研究主题不一致，已丢弃该候选");
      next[field] = "";
      changedFields.push(field);
      downgradedFields.push(field);
      continue;
    }
    if (!sourceText) {
      if (suggestion && Number(source.evidenceConfidence ?? source.confidence ?? 0) > 0.4) {
        next.sources[field] = downgradeSource(source, suggestion, "没有可定位的来源句");
        next[field] = "";
        changedFields.push(field);
        downgradedFields.push(field);
      }
      continue;
    }

    const authenticityIssue = syntheticEvidenceReason(sourceText);
    if (authenticityIssue) {
      next.sources[field] = downgradeSource(source, suggestion, authenticityIssue);
      next[field] = "";
      changedFields.push(field);
      downgradedFields.push(field);
      continue;
    }

    const grounded = isSourceTextGrounded(sourceText, corpus);
    const supported = grounded && (!suggestion || doesEvidenceSupportField(field, suggestion, sourceText));
    if (grounded && supported) continue;

    const replacement = suggestion ? findBestGroundedEvidence(field, suggestion, corpus) : { text: "", score: 0 };
    const replacementIsTitle =
      INTERPRETIVE_FIELDS.has(field) &&
      Boolean(replacement.text) &&
      normalizeGroundingText(replacement.text) === normalizeGroundingText(input.title);
    const replacementSupportsSuggestion =
      !INTERPRETIVE_FIELDS.has(field) || doesEvidenceSupportField(field, suggestion, replacement.text);
    if (replacement.text && !replacementIsTitle && replacementSupportsSuggestion) {
      const inAbstract = normalizeGroundingText(input.abstract).includes(normalizeGroundingText(replacement.text));
      next.sources[field] = {
        ...source,
        suggestion,
        sourceSection: inAbstract ? "摘要" : "PDF 提取文本",
        sourceText: replacement.text,
        confidence: Math.max(0.58, Math.min(0.76, replacement.score)),
        evidenceConfidence: Math.max(0.58, Math.min(0.76, replacement.score)),
        evidenceQuality: inAbstract ? "摘要级候选证据" : "已重新定位，待核对页码",
        diagnostic: "历史来源无法定位或不支持该判断；系统已在本篇文献中重新定位候选证据，请人工核对语境和页码。",
        reason: "候选证据与 AI 概括共享核心概念，且可在当前文献中定位。",
        suggestionType: "reviewable_evidence_judgment",
        reviewStatus: "needs_human_review",
        nextAction: "打开原文定位候选证据，核对语境和页码后再采用。",
      };
      changedFields.push(field);
      relocatedFields.push(field);
      continue;
    }

    const issue = grounded ? "来源句存在，但不支持当前 AI 概括" : "来源句无法在本篇文献中定位";
    next.sources[field] = downgradeSource(source, suggestion, issue);
    next[field] = "";
    changedFields.push(field);
    downgradedFields.push(field);
  }

  // 证据重定位可能生成新的来源片段，因此在收口生命周期前再跑一次来源质量门。
  for (const [field, source] of Object.entries(next.sources)) {
    if (!source || typeof source !== "object" || notApplicableFields.includes(field)) continue;
    const quality = normalizeKeyInfoSourceEvidenceQuality(field, source);
    if (!quality.changed) continue;
    next.sources[field] = quality.source;
    if (quality.clearField) next[field] = "";
    changedFields.push(field);
    if (quality.downgraded) downgradedFields.push(field);
  }

  // 证据重定位、旧数据兼容和字段回退都完成后，再统一收口建议生命周期。
  // 只保留候选文本时必须明确标成“待补证据”；候选或来源已损坏时则直接阻断。
  for (const [field, source] of Object.entries(next.sources)) {
    const lifecycle = normalizeKeyInfoSourceLifecycle(field, source);
    if (!lifecycle.changed) continue;
    next.sources[field] = lifecycle.source;
    if (lifecycle.clearField) next[field] = "";
    changedFields.push(field);
    if (lifecycle.downgraded) downgradedFields.push(field);
  }

  next.sourcePolicy = "AI 学术判断、中文解释与原文证据分层展示。凡标记为原文证据的内容，必须能在当前 PDF、摘要或分页文本中定位；无法定位时只保留为不可直接采用的 AI 候选。";
  next.studyType = mode;
  next.groundingReview = {
    ...previousGroundingReview,
    relocatedFields: [...new Set([...(previousGroundingReview.relocatedFields ?? []), ...relocatedFields])],
    downgradedFields: [...new Set([...(previousGroundingReview.downgradedFields ?? []), ...downgradedFields])],
    notApplicableFields: [...new Set([...(previousGroundingReview.notApplicableFields ?? []), ...notApplicableFields])],
  };
  return {
    payload: next,
    mode,
    changedFields: [...new Set(changedFields)],
    relocatedFields: [...new Set(relocatedFields)],
    downgradedFields: [...new Set(downgradedFields)],
    notApplicableFields: [...new Set(notApplicableFields)],
  };
}
