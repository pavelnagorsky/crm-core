-- «Разобрать деньги» and «Возврат не прошёл» in «Требует внимания».
ALTER TYPE "PlatformAttentionReason" ADD VALUE 'MONEY_UNRESOLVED';
ALTER TYPE "PlatformAttentionReason" ADD VALUE 'REFUND_DECLINED';
