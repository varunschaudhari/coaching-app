import { APP_LOCALES, type AppLocale } from '@coaching/types';
import type { TemplateKey } from './templates';

type Translated = Partial<Record<TemplateKey, { title: string; text: string }>>;

/**
 * Hindi and Marathi wording for app push messages to students and parents. Push needs no
 * approval, so these go out straight away. WhatsApp and SMS stay in English until the
 * institute gets the same templates approved in each language (see the README).
 * Dates, times and amounts in the parameters stay as they are written in English.
 */
export const TEMPLATE_TRANSLATIONS: Record<Exclude<AppLocale, 'en'>, Translated> = {
  hi: {
    'fee.reminder': {
      title: 'फ़ीस रिमाइंडर',
      text: 'प्रिय अभिभावक, {student} की {amount} फ़ीस {dueDate} को देय है। आप ऐप में या फ्रंट डेस्क पर भुगतान कर सकते हैं। - {institute}',
    },
    'fee.overdue': {
      title: 'फ़ीस बकाया',
      text: 'प्रिय अभिभावक, {student} की {amount} फ़ीस {dueDate} को देय थी और अभी बाकी है। कृपया ऐप में या फ्रंट डेस्क पर भुगतान करें। - {institute}',
    },
    'fee.paid': {
      title: 'भुगतान मिला',
      text: 'धन्यवाद। {student} के लिए {amount} मिल गए। रसीद {receiptNo} ऐप में है। - {institute}',
    },
    'attendance.absent': {
      title: 'आज अनुपस्थित',
      text: '{student} {date} को {subject} की कक्षा में अनुपस्थित थे। अगर यह अपेक्षित नहीं था, तो कृपया संस्थान से संपर्क करें। - {institute}',
    },
    'class.cancelled': {
      title: 'कक्षा रद्द',
      text: '{batch} की {date} को {time} बजे की {subject} कक्षा रद्द है।',
    },
    'test.published': {
      title: 'परिणाम जारी',
      text: '{test} का परिणाम: {student} ने {score} अंक पाए (रैंक {rank})। पूरी रिपोर्ट ऐप में देखें।',
    },
    'test.scheduled': {
      title: 'आने वाली परीक्षा',
      text: '{test} {date} को {time} बजे है। शुभकामनाएं!',
    },
    'homework.assigned': {
      title: 'नया होमवर्क',
      text: '{subject} का नया होमवर्क: {title}। {dueDate} तक जमा करें।',
    },
    'homework.checked': {
      title: 'होमवर्क जांचा गया',
      text: 'आपका होमवर्क "{title}" जांच लिया गया है: {grade}।',
    },
    'admission.welcome': {
      title: 'स्वागत है!',
      text: '{institute} में आपका स्वागत है! {student} का दाखिला {batch} में हो गया है। ऐप डाउनलोड करें और इसी मोबाइल नंबर से साइन इन करें।',
    },
    'live.starting': {
      title: 'लाइव कक्षा शुरू हो रही है',
      text: 'आपकी {subject} लाइव कक्षा {time} बजे शुरू होगी। ऐप से जुड़ें।',
    },
    'material.added': {
      title: 'नई अध्ययन सामग्री',
      text: 'लाइब्रेरी में {subject} की नई सामग्री: {title}।',
    },
    'doubt.answered': {
      title: 'डाउट का जवाब मिला',
      text: 'शिक्षक ने {chapter} में आपके डाउट का जवाब दिया है। देखने के लिए ऐप खोलें।',
    },
    'scholarship.registered': {
      title: 'स्कॉलरशिप टेस्ट पंजीकरण',
      text: '{student} का {test} के लिए {when} को पंजीकरण हो गया है। रोल नंबर {rollNo}। यह संदेश संभाल कर रखें। - {institute}',
    },
    'scholarship.result': {
      title: 'स्कॉलरशिप टेस्ट परिणाम',
      text: '{test} परिणाम: {student} ने {score} अंक पाए, रैंक {rank}, और {award} जीता। दाखिले के लिए हमें कॉल करें। - {institute}',
    },
    'ptm.booked': {
      title: 'मीटिंग बुक हो गई',
      text: '{teacher} के साथ आपकी मीटिंग {date} को {time} बजे बुक हो गई है।',
    },
    'ptm.published': {
      title: 'अभिभावक-शिक्षक बैठक',
      text: '{title} {date} को है। ऐप में हर शिक्षक के साथ समय बुक करें। - {institute}',
    },
    'ptm.reminder': {
      title: 'कल मीटिंग है',
      text: 'याद दिलाना: {student} के बारे में {teacher} के साथ आपकी मीटिंग {date} को {time} बजे है, {place}।',
    },
    'ptm.cancelled': {
      title: 'मीटिंग रद्द',
      text: '{date} की {title} रद्द कर दी गई है। {reason} - {institute}',
    },
    'badge.earned': {
      title: 'नया बैज',
      text: '{student} ने {badge} बैज जीता: {reason}।',
    },
  },
  mr: {
    'fee.reminder': {
      title: 'फी स्मरणपत्र',
      text: 'प्रिय पालक, {student} यांची {amount} फी {dueDate} रोजी भरायची आहे. तुम्ही ॲपमध्ये किंवा फ्रंट डेस्कवर भरू शकता. - {institute}',
    },
    'fee.overdue': {
      title: 'फी थकीत',
      text: 'प्रिय पालक, {student} यांची {amount} फी {dueDate} रोजी भरायची होती आणि अजून बाकी आहे. कृपया ॲपमध्ये किंवा फ्रंट डेस्कवर भरा. - {institute}',
    },
    'fee.paid': {
      title: 'पेमेंट मिळाले',
      text: 'धन्यवाद. {student} साठी {amount} मिळाले. पावती {receiptNo} ॲपमध्ये आहे. - {institute}',
    },
    'attendance.absent': {
      title: 'आज गैरहजर',
      text: '{student} {date} रोजी {subject} च्या वर्गाला गैरहजर होते. हे अपेक्षित नसल्यास कृपया संस्थेशी संपर्क साधा. - {institute}',
    },
    'class.cancelled': {
      title: 'वर्ग रद्द',
      text: '{batch} चा {date} रोजी {time} वाजताचा {subject} चा वर्ग रद्द झाला आहे.',
    },
    'test.published': {
      title: 'निकाल जाहीर',
      text: '{test} चा निकाल: {student} यांना {score} गुण मिळाले (रँक {rank}). पूर्ण अहवाल ॲपमध्ये पाहा.',
    },
    'test.scheduled': {
      title: 'येणारी परीक्षा',
      text: '{test} {date} रोजी {time} वाजता आहे. शुभेच्छा!',
    },
    'homework.assigned': {
      title: 'नवीन गृहपाठ',
      text: '{subject} चा नवीन गृहपाठ: {title}. {dueDate} पर्यंत जमा करा.',
    },
    'homework.checked': {
      title: 'गृहपाठ तपासला',
      text: 'तुमचा गृहपाठ "{title}" तपासला आहे: {grade}.',
    },
    'admission.welcome': {
      title: 'स्वागत आहे!',
      text: '{institute} मध्ये स्वागत आहे! {student} यांचा प्रवेश {batch} मध्ये झाला आहे. ॲप डाउनलोड करा आणि याच मोबाइल नंबरने साइन इन करा.',
    },
    'live.starting': {
      title: 'लाइव्ह वर्ग सुरू होत आहे',
      text: 'तुमचा {subject} लाइव्ह वर्ग {time} वाजता सुरू होईल. ॲपमधून सामील व्हा.',
    },
    'material.added': {
      title: 'नवीन अभ्यास साहित्य',
      text: 'लायब्ररीत {subject} चे नवीन साहित्य: {title}.',
    },
    'doubt.answered': {
      title: 'शंकेचे उत्तर मिळाले',
      text: 'शिक्षकांनी {chapter} मधील तुमच्या शंकेचे उत्तर दिले आहे. पाहण्यासाठी ॲप उघडा.',
    },
    'scholarship.registered': {
      title: 'शिष्यवृत्ती परीक्षा नोंदणी',
      text: '{student} यांची {test} साठी {when} रोजी नोंदणी झाली आहे. रोल नंबर {rollNo}. हा संदेश जपून ठेवा. - {institute}',
    },
    'scholarship.result': {
      title: 'शिष्यवृत्ती परीक्षा निकाल',
      text: '{test} निकाल: {student} यांना {score} गुण, रँक {rank}, आणि {award} मिळाले. प्रवेशासाठी आम्हाला कॉल करा. - {institute}',
    },
    'ptm.booked': {
      title: 'मीटिंग बुक झाली',
      text: '{teacher} यांच्यासोबत तुमची मीटिंग {date} रोजी {time} वाजता बुक झाली आहे.',
    },
    'ptm.published': {
      title: 'पालक-शिक्षक सभा',
      text: '{title} {date} रोजी आहे. ॲपमध्ये प्रत्येक शिक्षकांसोबत वेळ बुक करा. - {institute}',
    },
    'ptm.reminder': {
      title: 'उद्या मीटिंग आहे',
      text: 'आठवण: {student} बद्दल {teacher} यांच्यासोबत तुमची मीटिंग {date} रोजी {time} वाजता आहे, {place}.',
    },
    'ptm.cancelled': {
      title: 'मीटिंग रद्द',
      text: '{date} ची {title} रद्द झाली आहे. {reason} - {institute}',
    },
    'badge.earned': {
      title: 'नवीन बॅज',
      text: '{student} यांनी {badge} बॅज मिळवला: {reason}.',
    },
  },
};

export function isMessageLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && (APP_LOCALES as readonly string[]).includes(value);
}
