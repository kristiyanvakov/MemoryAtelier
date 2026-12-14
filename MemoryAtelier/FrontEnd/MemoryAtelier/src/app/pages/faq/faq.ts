import { Component } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { I18nService } from '../../services/i18n/i18n';
import { SeoService } from '../../services/seo/seo';

interface FaqItem {
  q: { bg: string; en: string };
  a: { bg: string; en: string };
}

// Отговорите следват общите условия (/terms) — при промяна там обновявайте и тук.
const FAQ: FaqItem[] = [
  {
    q: { bg: 'Какво предлага Memory Atelier?', en: 'What does Memory Atelier offer?' },
    a: {
      bg: 'Memory Atelier е български онлайн магазин за ръчно изработени декорации, свещи, кашпи и подаръци. Всеки артикул е направен на ръка с внимание към детайла.',
      en: 'Memory Atelier is a Bulgarian online shop for handmade decorations, candles, planters and gifts. Every item is made by hand with attention to detail.'
    }
  },
  {
    q: { bg: 'Как мога да направя поръчка?', en: 'How can I place an order?' },
    a: {
      bg: 'Можете да разглеждате и да добавяте продукти в количката без профил — те се запазват. За да завършите поръчката, влезте в профила си или се регистрирате безплатно; количката ви се пренася автоматично.',
      en: 'You can browse and add products to your cart without an account, and they are kept. To complete the order, sign in or register for free; your cart carries over automatically.'
    }
  },
  {
    q: { bg: 'Какви са начините на плащане?', en: 'What payment methods are available?' },
    a: {
      bg: 'Приемаме плащане в брой на куриера при доставка (наложен платеж) или по банков път. При банков превод получавате отделен имейл с данните за плащане.',
      en: 'We accept cash on delivery (paid to the courier) or bank transfer. If you choose bank transfer, you receive a separate email with the payment details.'
    }
  },
  {
    q: { bg: 'Как се доставя поръчката и колко струва доставката?', en: 'How is the order delivered and what does delivery cost?' },
    a: {
      bg: 'Доставяме в България до посочен от вас адрес или до избран офис на куриер (Speedy). Разходите за доставка са за сметка на купувача и се заплащат директно на куриера при получаване — не са включени в цената на продуктите.',
      en: 'We deliver within Bulgaria to an address of your choice or to a courier office you select (Speedy). Delivery costs are paid by the buyer directly to the courier on receipt and are not included in the product prices.'
    }
  },
  {
    q: { bg: 'Мога ли да върна поръчката?', en: 'Can I return my order?' },
    a: {
      bg: 'Да. Имате право да върнете поръчката си в 14-дневен срок след получаването ѝ, без да посочвате причина, освен за продукти, изработени по индивидуална поръчка. Продуктът трябва да е неизползван, в добър търговски вид и в оригиналната си опаковка. Сумата се възстановява по банков път до 30 дни.',
      en: 'Yes. You can return your order within 14 days of receiving it without giving a reason, except for items made to your individual specification. The item must be unused, in good commercial condition and in its original packaging. Refunds are made by bank transfer within 30 days.'
    }
  },
  {
    q: { bg: 'Как да се свържа с вас?', en: 'How can I contact you?' },
    a: {
      bg: 'Пишете ни през контактната форма на сайта или на memoryatelier25@gmail.com. Може да ни намерите и в Instagram (@memoryatelier25).',
      en: 'Write to us through the contact form on the site or at memoryatelier25@gmail.com. You can also find us on Instagram (@memoryatelier25).'
    }
  }
];

@Component({
  selector: 'app-faq',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './faq.html',
  styleUrl: './faq.css'
})
export class Faq {
  readonly items = FAQ;

  constructor(public i18n: I18nService, private router: Router, seo: SeoService) {
    seo.update({
      title: 'Често задавани въпроси | Memory Atelier',
      description: 'Отговори за поръчки, плащане, доставка и връщане в Memory Atelier — български онлайн магазин за ръчно изработени подаръци и декорации.',
      titleEn: 'Frequently asked questions | Memory Atelier',
      descriptionEn: 'Answers about ordering, payment, delivery and returns at Memory Atelier — a Bulgarian online shop for handmade gifts and decor.',
      path: '/faq'
    });
    // Структурираните данни са на български — езикът на индексираната версия на страницата.
    seo.setJsonLd('faq-jsonld', {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ.map(item => ({
        '@type': 'Question',
        name: item.q.bg,
        acceptedAnswer: { '@type': 'Answer', text: item.a.bg }
      }))
    });
  }

  goHome() { this.router.navigate(['/home']); }
}
