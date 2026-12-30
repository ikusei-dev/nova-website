---
slug: hayabusa2-ion-engine-tech
title: はやぶさ2のイオンエンジン「μ10」：燃料効率約10倍と長距離航行を支える運用技術
shortTitle: はやぶさ2のイオンエンジンと運用技術
description: JAXAの小惑星探査機「はやぶさ2」に搭載されたマイクロ波放電式イオンエンジンμ10の推進原理（キセノン・秒速約30km噴射）と、クロス運転などの長寿命化運用を解説します。
category: rockets-tech
tags: ["はやぶさ2", "イオンエンジン", "JAXA", "電気推進", "宇宙技術"]
publishedAt: "2026-12-30"
updatedAt: "2026-12-30"
status: published
featured: false
readMinutes: 5
author: 宇宙船NOVA編集部
editor: 宇宙船NOVA 科学コンテンツ編集チーム
image: /images/articles/hayabusa2-ion-engine-tech/cover.jpg
imageAlt: NASAグレン研究センターのイオン推進実験装置（NASA/GRC GRC-1970-C-02492）
imageCredit: NASA / Glenn Research Center（参考画像：イオン推進実験装置 GRC-1970-C-02492）
imageSourceUrl: https://images.nasa.gov/details/GRC-1970-C-02492
imageLicense: NASA Media Usage Guidelines（参考画像）
youtubeVideoIds: ["hayabusa2-ion-engine"]
relatedSlugs: ["asteroid-sample-return", "parker-solar-probe-corona"]
sources:
  - label: "JAXA はやぶさ2プレスキット／主要技術（イオンエンジン）"
    url: "https://www.isas.jaxa.jp/topics/files/20150722_hayabusa2_press_kit.pdf#page=13"
  - label: "JAXA宇宙科学研究所／イオンエンジンの往路運転"
    url: "https://www.isas.jaxa.jp/feature/hayabusa2/haya2_04.html"
  - label: "JAXA はやぶさ2プロジェクト／トリフネフライバイ後のイオンエンジン運転"
    url: "https://nanohana01.isas.jaxa.jp/topics/20260928_IES/"
sourcePublishedAt: "2026-09-28"
imageIsReference: true
---

## 化学ロケットと電気推進（イオンエンジン）の違い

一般的なロケットが燃料を燃焼させて大きな推力を短時間で生み出すのに対し、探査機「はやぶさ2」が深宇宙の往復航行に用いた**イオンエンジン（μ10）**は、電気の力で推進剤を加速する「電気推進エンジン」です。

μ10では不活性ガスのキセノン（Xe）にマイクロ波を照射してプラズマ化し、プラスの電気を帯びたキセノンイオンを静電気力で**秒速約30 km**の高速に加速して噴射します。同時に、探査機がマイナスに帯電するのを防ぐため、中和器から同じ数の電子を放出して電気的バランスを保っています。

## 推力は約10 mN、しかし燃費は約10倍

イオンエンジン1台あたりの推力は約10 mN（地球上で1円玉を少し上回る程度のわずかな力）ですが、化学推進エンジンに比べて**比推力（燃費）が約10倍**という圧倒的な効率を誇ります。

空気抵抗がほとんどない宇宙空間では、この小さな力を数千時間にわたって連続で加え続けることで、探査機を大きく加速・減速させ、小惑星リュウグウとの往復や、さらに先の拡張ミッション（小惑星1998 KY26への航行）を可能にしています。

## 長期運用を支える冗長設計と「クロス運転」

はやぶさ2には4台のイオンエンジン（A〜D）が搭載され、通常は最大3台を同時運転できる構成となっています。長期間の稼働で部品の消耗が進んだ際にも運用を継続できるよう、イオンを生成する部分と電子を放出する中和器を別のエンジン間で組み合わせて動かす「クロス運転」や制御モードの切り替えなど、初号機「はやぶさ」の経験を生かした運用技術が取り入れられています。2026年の拡張ミッションでは、実際に別々のエンジンのイオン源と中和器を組み合わせて運転を再開しました。
