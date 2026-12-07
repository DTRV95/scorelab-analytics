import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AppLayout } from "@/components/layout/AppLayout";
import { ValueBoard } from "@/components/ValueBoard";
import { fadeUp, stagger } from "@/lib/motion";
import {
  fetchValueBoard,
  type ValueSnapshot,
} from "@/lib/valueBoard";

/**
 * Todas as apostas que hoje passam a barra.
 *
 * A mesma secção da página inicial, sem o corte às três. Não há aqui nada
 * de diferente de propósito: se a lista completa precisasse de outra
 * leitura, a versão curta na página inicial estaria a esconder qualquer
 * coisa — e o que está lá é o princípio da mesma lista, não um resumo
 * dela.
 */
export default function Value() {
  const [estado, setEstado] = useState<{
    snapshot: ValueSnapshot | null;
    loading: boolean;
    failed: boolean;
  }>({ snapshot: null, loading: true, failed: false });

  useEffect(() => {
    const controlo = new AbortController();

    fetchValueBoard()
      .then((snapshot) => setEstado({ snapshot, loading: false, failed: false }))
      .catch((erro) => {
        if (controlo.signal.aborted) return;
        void erro;
        setEstado({ snapshot: null, loading: false, failed: true });
      });

    return () => controlo.abort();
  }, []);

  return (
    <AppLayout>
      <motion.div
        variants={stagger}
        initial="hidden"
        animate="show"
        className="space-y-4"
      >
        <motion.div variants={fadeUp}>
          <h1 className="sl-section-title">Valor</h1>
          <p className="sl-meta mt-1">
            O que o modelo dá contra o que as casas pagam, em todos os jogos
            que aí vêm.
          </p>
        </motion.div>

        <motion.div variants={fadeUp}>
          <ValueBoard
            snapshot={estado.snapshot}
            loading={estado.loading}
            failed={estado.failed}
            limit={0}
          />
        </motion.div>
      </motion.div>
    </AppLayout>
  );
}
