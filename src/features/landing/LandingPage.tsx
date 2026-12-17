import { LandingNav } from './LandingNav';
import { HeroSection } from './HeroSection';
import { FeaturesSection } from './FeaturesSection';
import { HowItWorksSection } from './HowItWorksSection';
import { LandingFooter } from './LandingFooter';
import styles from './LandingPage.module.css';

interface LandingPageProps {
  onEnterStudio: () => void;
}

export function LandingPage({ onEnterStudio }: LandingPageProps) {
  return (
    <div className={styles.page}>
      <LandingNav onEnterStudio={onEnterStudio} />
      <main>
        <HeroSection onEnterStudio={onEnterStudio} />
        <FeaturesSection />
        <HowItWorksSection onEnterStudio={onEnterStudio} />
      </main>
      <LandingFooter onEnterStudio={onEnterStudio} />
    </div>
  );
}
