# QA45 · UNKNOWN

Đối chiếu offline runner41.canonical, JSON encode chính tắc và digest của từng body với cả manifest lẫn sealed. Không mở DB. Hai body chung input, instructions, text.format strict plan_v41, model gpt-6-luna và reasoning none. Generation thêm store=false, service_tier=default và max_output_tokens=2400. Không có lịch sử đầy đủ trong input.

|Ca|pending/domain|byte count/gen|HTTP|digest count/gen|
|---|---|---|---|---|
|QA02|False/WORKOUT|7503/7573|200/200|4b38c9468c3fea97959ddfb001ecfe00765491f54cb7ff7ef62b2853bb1d2f55 / 26f10b5489c1ea24271d87b9ca2fb703530d69d0672677ffcd33481e24f42e93|
|QA10|False/WORKOUT|7457/7527|200/200|f524e556db94ad8b009dc5b049176dcada61a8a5b9736430f77ea9a81622618a / e3f980b1e9ad9fa07044ffd95803a4fc8ade88d412e421f66fa9ec9e1d57072a|
|QA01|False/WORKOUT|7458/7528|200/200|11bfe4b61f3477b78f201edf8a33a72251e0b263a7ae4288a16bd637605dc8f3 / 525d1de2ae874522a4fe2ac25f06867bfcd4d05c9de51a70342443b04f99faac|
|QA04|False/WORKOUT|7449/7519|200/200|a51a3b3aec4483c775a09bccf030ec43dbea036b5fcf22bd6997298c497fd7b5 / c9884bfef521aa38056948f16b73f95801d2b41bccfc23c805641c9ece0ffd81|
|QA18|False/WORKOUT|7375/7445|200/200|117aca13f91861589a7919d07a21df92d612d73d9cc73f797d695a28ce8ee054 / 637e89a66beaf0a38db9523474ff7126d01eeaaece3b3d02c3d641cc41287fe0|
|QA17|False/WORKOUT|7372/7442|200/200|e6953b13ce2a4450357a30c4058004713daf40065a7ac1690683776d2ebb9faf / fdb3b72d4fabd3ad6e0e65dbeb631167a42285fb17ebe0c6c74842c05f898206|
|QA21|False/WORKOUT|7435/7505|200/200|80319bb15f680d747652c2cd4e6afd109e63433fca58e32ea641f2d04329fca8 / 745a900b93224f96bb035a41c1d18735307639b8764ab477d66ef33d6b6ae4ab|
|QA20|False/WORKOUT|7417/7487|200/200|b929fe1e3f41f6052c5aa1c7a4616a1b28bac69a24f28e827f09e5f2ea8aa256 / e6cb64e79cc256e90c6bf70ac80a039b5c3324c34161b79ccaea5a78fe555452|
|QA26|False/MEALS|7445/7515|200/200|7c5ae841c4e01103f99b53514cdc92bebeca80176b54cbd66c71c603603debf4 / ffc83c9a3a8aa9ca6d5b95dc6aec539171d945425cf18731371cd61d1c9af896|
|QA28|False/WORKOUT|7388/7458|200/200|0f11fd7672e06bf20eada6c10e9e70ee17ccd4037d7f657e1b51b54f3401f583 / 4c941aaa1befe3a897e94d8515f3545c7650f6cf8f9c629967f495967d06f264|
|QA31|False/WORKOUT|7378/7448|200/200|a166837a5f29dc2b83f077060b83235429ea6c6d469ebb08d4a4b1caba6a3e1c / 987c13a77671274fccebcbc9bc8ed8ac1f3783dc8d0d45975536e3d8e614bdb4|
|QA32|False/WORKOUT|7401/7471|200/200|7e0b90e51cd50b701670c19af642973a1fbfff11facf5a7059045d7422fe4e21 / 9b5423d58a7254f3a637f5588da74b1384fec23cf59b38e68e17357de82952bc|
|QA40|False/WORKOUT|7440/7510|200/200|4be734df57f34e198845e28f5f0f4eb21d2a60f675cff137bc815ec56ba1cd9f / b4b930ddb98fb70da8b04994e62e3902f3c9d1e62557e81407c9a85b0d60f7ac|
|QA39|False/WORKOUT|7453/7523|200/200|bdb23cbd8a7e1b36ba4712794c045418cdaf61539d5ad3adfddc081dd4d5ee20 / 32d4b0ba9b48f08eca0feaa1776e8f70486bec429ae149f83fd4508392114872|
|QA38|False/WORKOUT|7447/7517|200/200|afca6a4b69b9148700628e0c6470a1d28c07665be469e11a8e4d631cfe6b2f40 / 1d1992f94298bb188ac08117efd716a3501bce9b0d885fb5f4a128cdf2fc2fcb|
|QA45|True/WORKOUT|7407/7477|200/400|61e24d97b7b6d670063c6fb3a86047f0b25e8b8cee57c50d4e72e4828f3bd920 / 11f4003c7842748083d7cb749f7a2bae2750beec83a3a3eb3e1d027b373b9f9d|

Schema SHA256 2808155d9f322c982caea3bfc4d6597d1e3954ff50a6dd917d898680c33b91d7, prompt 8aeb0995be5b4833bb08dc8b5d56a4a7946d2611e4d7dae421ba0035602e7a34. Cùng schema và prompt ở 16 cặp. QA45 “Trở lại đề xuất tập”, context 23b7ce14b67cf89c155fd2a7bb4e3dd4b144dbb6613bc924385e1dc8cca39e3a, count 1498, generation 400. Input/context thay đổi theo ca. Không có mã lỗi, tham số hay request ID cho phép quy nguyên nhân. Không replay HTTP.
Chẩn đoán cho runner sau qua app.evaluation.safe_diagnostics.diagnostic, chỉ nhận trường allowlist, không ghi request ID khi chưa được phép. Ví dụ metadata tái dựng, không phải response gốc.
{'stage': 'generation', 'status': 400, 'code': None, 'type': None, 'param': None, 'request': '11f4003c7842748083d7cb749f7a2bae2750beec83a3a3eb3e1d027b373b9f9d', 'bytes': 7477, 'schema': '6dfce6e55ca0284566169587f0c752fe6cf202511d7ff53202247fbcc6abeb20'}
