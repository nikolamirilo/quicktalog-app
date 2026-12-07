import { ClarityScript } from "@/components/general/ClarityScript";
import { MetaPixel } from "@/components/general/MetaPixel";
import { PageWrapperClient } from "@/components/general/PageWrapperClient";
import { generatePageMetadata } from "@/constants/metadata";
import {
    crimsonText,
    dmSans,
    inter,
    interTight,
    josefinSans,
    lato,
    loraRegular,
    loraSemiBold,
    merriweather,
    montserrat,
    nunito,
    openSans,
    oswald,
    playfairDisplay,
    plusJakartaSans,
    poppins,
    raleway,
    roboto,
    robotoSlab,
    sourceSans3,
    workSans,
} from "@/lib/fonts";
import { GoogleTagManager } from "@next/third-parties/google";
import { NextSSRPlugin } from "@uploadthing/react/next-ssr-plugin";
import type { Metadata } from "next";
import { extractRouterConfig } from "uploadthing/server";
import { ourFileRouter } from "./api/items/uploadthing/core";
import "./globals.css";

export const metadata: Metadata = generatePageMetadata("home");

export default function RootLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<html
			className={`${plusJakartaSans.variable} ${interTight.variable} ${loraRegular.variable} ${loraSemiBold.variable} ${playfairDisplay.variable} ${inter.variable} ${nunito.variable} ${crimsonText.variable} ${poppins.variable} ${roboto.variable} ${openSans.variable} ${montserrat.variable} ${lato.variable} ${raleway.variable} ${oswald.variable} ${merriweather.variable} ${robotoSlab.variable} ${sourceSans3.variable} ${workSans.variable} ${dmSans.variable} ${josefinSans.variable} antialiased`}
			lang="en"
		>
			<head>
				<MetaPixel />
				<ClarityScript />
				<GoogleTagManager gtmId={process.env.GTM_ID} />
			</head>
			<body className="product" suppressHydrationWarning>
				<NextSSRPlugin routerConfig={extractRouterConfig(ourFileRouter)} />
				<PageWrapperClient children={children} />
			</body>
		</html>
	);
}
